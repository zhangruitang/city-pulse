#pragma once
// 每个进程或 WebAssembly 实例只装入一张图。两个入口共享选边、换边和回放数据。
#include <cstdlib>
#include <string>
#define main cityPipeConsoleMain
#include "CityPipe.inc"
#undef main

namespace pulse {
static_assert(sizeof(int) == 4, "The viewer expects 32-bit integers");
using WriteBlock = function<void(const vector<int>&)>;
using Clock = std::chrono::steady_clock;
struct Plan {
    vector<int> order;
    long long micros;
    size_t bytes;
};

void printEdge(ostream& out, int id) {
    const auto& p = pipes[id];
    out << '[' << id << ',' << p.endpointA << ',' << p.endpointB << ',' << p.weight << ']';
}

void printPlan(ostream& out, const Plan& plan, bool compact) {
    out << "{\"weight\":" << calculateTotalWeight(plan.order)
         << ",\"micros\":" << plan.micros << ",\"bytes\":" << plan.bytes
         << ",\"order\":[";
    bool first = true;
    if (!compact) for (auto id : plan.order) {
        if (!first) out << ',';
        printEdge(out, id);
        first = false;
    }
    out << "]}";
}

void printRoots(ostream& out) {
    out << '[';
    for (int i = 1; i <= nodeCount; ++i) {
        if (i > 1) out << ',';
        out << findComponentRoot(i);
    }
    out << ']';
}

long long elapsed(Clock::time_point from) {
    return chrono::duration_cast<chrono::microseconds>(Clock::now() - from).count();
}

// After timing both algorithms, replay the original union operations
// first in file order, then in the order accepted by Kruskal.
// Store root changes, not snapshots of the whole forest. 3 ints per union.
struct Observation {
    vector<int> changes, chain;
    int position=0;
    void read(int id, int at, bool watch) {
        const auto& e = pipes[id];
        int x=e.endpointA, y=e.endpointB;
        if (watch && chain.size()<4) {
            for (int v : {x,y}) {
                if (parentNode[parentNode[v]] == parentNode[v]) continue;
                vector<int> path{v};
                while (parentNode[path.back()]!=path.back()) path.push_back(parentNode[path.back()]);
                if (path.size()>chain.size()) {chain=move(path);position=at;}
            }
        }
        while(parentNode[x]!=x) x=parentNode[x];
        while(parentNode[y]!=y) y=parentNode[y];
        if (!mergeComponents(e.endpointA,e.endpointB)) return;
        if (parentNode[x]==x) swap(x,y);
        changes.insert(changes.end(),{id,x,y});
    }
};
void list(ostream& out, const vector<int>& v) {
    out << '[';
    for (size_t i=0;i<v.size();++i) {if(i)out<<',';out<<v[i];}
    out << ']';
}
void recordPath(ostream& out, const Observation& observed){
    out<<"{\"at\":"<<observed.position<<",\"chain\":";
    list(out, observed.chain);
    out<<'}';
}
bool printStudy(ostream& out, const Plan& prim, const Plan& kruskal, int groups, const WriteBlock& writeBlock) {
    const bool compact=nodeCount>100000;
    const size_t size=prim.order.size();
    Observation original, sorted;
    original.changes.reserve(3*size);
    sorted.changes.reserve(3*size);
    resetDisjointSet();
    for(int id=1;id<=pipeCount;id++)original.read(id,id,true);
    resetDisjointSet();
    if(pipeCount<=18000) {
        // Include skipped inspections in the demonstration of path compression.
        vector<int> order(pipeCount);
        for(int i=0;i<pipeCount;i++) order[i]=i+1;
        sort(order.begin(),order.end(),comparePipesByWeightThenId);
        for(int i=0;i<pipeCount && sorted.changes.size()<3*size;i++)
            sorted.read(order[i],i+1,true);
    } else {
        // Skips cannot merge roots. The accepted order suffices for colours.
        for(int id:kruskal.order) sorted.read(id,0,false);
    }
    if(original.changes.size()!=3*size || sorted.changes.size()!=3*size) return false;
    if(compact) {
        // One locally streamed packet. No million-element nested JSON arrays.
        writeBlock(prim.order);
        writeBlock(kruskal.order);
        vector<int> values(nodeCount);
        for(int i=1;i<=nodeCount;i++)values[i-1]=findComponentRoot(i);
        writeBlock(values);
        writeBlock(original.changes);
        writeBlock(sorted.changes);
        values.resize(pipeCount+1);values[0]=0;
        for(int col=0;col<3;col++){
            for(int i=1;i<=pipeCount;i++)
                values[i]=col==0?pipes[i].endpointA:col==1?pipes[i].endpointB:pipes[i].weight;
            writeBlock(values);
        }
    }
    out << "{\"n\":" << nodeCount << ",\"m\":" << pipeCount
         << ",\"groups\":" << groups << ",\"prim\":";
    printPlan(out, prim,compact);
    out << ",\"kruskal\":";
    printPlan(out, kruskal,compact);
    out<<",\"initialPath\":";
    recordPath(out, original);
    out<<",\"sortedPath\":";
    recordPath(out, sorted);
    if(compact)out<<",\"packed\":1";
    else {
        out<<",\"initialJoins\":";
        list(out, original.changes);
        out<<",\"sortedJoins\":";
        list(out, sorted.changes);
    }
    out << ",\"roots\":";
    if(compact)out<<"[]";
    else printRoots(out);
    // 展示用的背景边等距抽取，完整的计算和故障恢复永远使用原始图。
    int visible = min(18000, pipeCount);
    out << ",\"context\":[";
    for (int i = 0; i < visible; ++i) {
        if (i) out << ',';
        printEdge(out, 1 + int(1LL * i * pipeCount / visible));
    }
    out << "]}";
    return true;
}

bool failPipe(ostream& out, vector<int>& selected, int failed) {
    const auto start = Clock::now();
    int replacement = rerouteAfterFailure(selected, failed);
    long long micros = elapsed(start);
    if (replacement < 0) {
        out << "{\"error\":\"NOT_ACTIVE\"}";
        return false;
    }
    // 原函数在查找替代管道之前，用剩余树边重建了并查集。
    // 保留这一瞬间的两个片区，供动画查看断口和所有可用跨区管道。
    const int a = findComponentRoot(pipes[failed].endpointA);
    const int b = findComponentRoot(pipes[failed].endpointB);
    out << "{\"failed\":";
    printEdge(out, failed);
    out << ",\"replacement\":";
    if (replacement) printEdge(out, replacement);
    else out << "null";
    out << ",\"micros\":" << micros
         << ",\"weight\":" << calculateTotalWeight(selected)
         << ",\"groups\":" << nodeCount - int(selected.size())
         << ",\"sides\":\"";
    int left=0,right=0;
    for (int i = 1; i <= nodeCount; ++i) {
        int root = findComponentRoot(i);
        left+=root==a;right+=root==b;
        out << (root == a ? '1' : root == b ? '2' : '0');
    }
    out << "\",\"sideCounts\":["<<left<<','<<right<<"],\"options\":[";
    int count = 0;
    vector<int> visible;
    for (int i = 1; i <= pipeCount; ++i) {
        if (isPipeBroken[i]) continue;
        int x = findComponentRoot(pipes[i].endpointA), y = findComponentRoot(pipes[i].endpointB);
        if ((x == a && y == b) || (x == b && y == a)) {
            if (visible.size()<16 || comparePipesByWeightThenId(i,visible.back())) {
                auto pos=lower_bound(visible.begin(),visible.end(),i,comparePipesByWeightThenId);
                visible.insert(pos,i);
                if(visible.size()>16)visible.pop_back();
            }
            ++count;
        }
    }
    for(size_t i=0;i<visible.size();i++){
        if(i)out<<',';
        printEdge(out, visible[i]);
    }
    out << "],\"optionCount\":" << count << ",\"roots\":";
    rebuildComponentsFromPipes(selected);
    printRoots(out);
    out << '}';
    return true;
}

bool readCsv(istream& input) {
    if (input.peek() == 0xef) {
        char bom[3];
        input.read(bom, 3);
        if (!input || string(bom, 3) != "\xef\xbb\xbf") return false;
    }
    if (!readPipeNetwork(input, true)) return false;
    input >> ws;
    if (!input.eof()) return false;
    return true;
}

struct Session {
    Plan prim, kruskal;
    vector<int> active;
    char plan = 0;

    int start(ostream& out, const WriteBlock& writeBlock) {
        const int groups = countInitialComponents();
        int peak = 0;
        auto t = Clock::now();
        auto p = buildPrimForest(peak);
        prim = Plan{move(p), elapsed(t), size_t(nodeCount) * sizeof(bool) + size_t(peak) * sizeof(PrimCandidate)};
        prim.bytes += prim.order.size() * sizeof(int);
        t = Clock::now();
        auto k = buildKruskalForest(groups);
        kruskal = Plan{move(k), elapsed(t), size_t(2 * nodeCount + pipeCount) * sizeof(int)};
        kruskal.bytes += kruskal.order.size() * sizeof(int);
        if (prim.order.size() != size_t(nodeCount - groups) ||
            kruskal.order.size() != prim.order.size() ||
            calculateTotalWeight(prim.order) != calculateTotalWeight(kruskal.order)) return 3;
        return printStudy(out, prim, kruskal, groups, writeBlock) ? 0 : 3;
    }

    void reset(ostream& out) {
        plan = 0;
        fill(isPipeBroken, isPipeBroken + pipeCount + 1, false);
        out << R"({"reset":true})";
    }

    void cut(ostream& out, char requested, int id) {
        if (plan && plan != requested) {
            out << R"({"error":"RESET_REQUIRED"})";
            return;
        }
        if (!plan) active = requested == 'P' ? prim.order : kruskal.order;
        if (failPipe(out, active, id)) plan = requested;
    }
};
} // namespace pulse
