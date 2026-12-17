// 本文件只负责在原控制台程序与界面之间传输数据。每次导入独占一个进程。
// 复用原始图结构、两份选边顺序以及指定管道断裂后的换边函数。
#include <cstdlib>
#include <string>
#define main cityPipeConsoleMain
#include "CityPipe.inc"
#undef main

namespace {
using Clock = std::chrono::steady_clock;
struct Plan {
    vector<int> order;
    long long micros;
    size_t bytes;
};

void printEdge(int id) {
    const auto& p = pipes[id];
    cout << '[' << id << ',' << p.endpointA << ',' << p.endpointB << ',' << p.weight << ']';
}

void printPlan(const Plan& plan, bool compact) {
    cout << "{\"weight\":" << calculateTotalWeight(plan.order)
         << ",\"micros\":" << plan.micros << ",\"bytes\":" << plan.bytes
         << ",\"order\":[";
    bool first = true;
    if (!compact) for (auto id : plan.order) {
        if (!first) cout << ',';
        printEdge(id);
        first = false;
    }
    cout << "]}";
}

void printRoots() {
    cout << '[';
    for (int i = 1; i <= nodeCount; ++i) {
        if (i > 1) cout << ',';
        cout << findComponentRoot(i);
    }
    cout << ']';
}

long long elapsed(Clock::time_point from) {
    return chrono::duration_cast<chrono::microseconds>(Clock::now() - from).count();
}

// These observations are made AFTER both timed calls. Replay the existing
// student's DSU primitives, one pass in file order, another in accepted order.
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
void list(const vector<int>& v) {
    cout << '[';
    for (size_t i=0;i<v.size();++i) {if(i)cout<<',';cout<<v[i];}
    cout << ']';
}
void recordPath(const Observation& observed){
    cout<<"{\"at\":"<<observed.position<<",\"chain\":";
    list(observed.chain);
    cout<<'}';
}
void binaryInts(ofstream& stream,const vector<int>& v){
    static_assert(sizeof(int)==4,"The local viewer expects 32-bit integers");
    if(!v.empty()) stream.write(reinterpret_cast<const char*>(v.data()),v.size()*sizeof(int));
}
bool printStudy(const Plan& prim, const Plan& kruskal, int groups) {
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
        ofstream packet("study.bin",ios::binary);
        binaryInts(packet,prim.order);
        binaryInts(packet,kruskal.order);
        vector<int> values(nodeCount);
        for(int i=1;i<=nodeCount;i++)values[i-1]=findComponentRoot(i);
        binaryInts(packet,values);
        binaryInts(packet,original.changes);
        binaryInts(packet,sorted.changes);
        values.resize(pipeCount+1);values[0]=0;
        for(int col=0;col<3;col++){
            for(int i=1;i<=pipeCount;i++)
                values[i]=col==0?pipes[i].endpointA:col==1?pipes[i].endpointB:pipes[i].weight;
            binaryInts(packet,values);
        }
        packet.close();
        if(!packet)return false;
    }
    cout << "{\"n\":" << nodeCount << ",\"m\":" << pipeCount
         << ",\"groups\":" << groups << ",\"prim\":";
    printPlan(prim,compact);
    cout << ",\"kruskal\":";
    printPlan(kruskal,compact);
    cout<<",\"initialPath\":";
    recordPath(original);
    cout<<",\"sortedPath\":";
    recordPath(sorted);
    if(compact)cout<<",\"packed\":1";
    else {
        cout<<",\"initialJoins\":";
        list(original.changes);
        cout<<",\"sortedJoins\":";
        list(sorted.changes);
    }
    cout << ",\"roots\":";
    if(compact)cout<<"[]";
    else printRoots();
    // 展示用的背景边等距抽取，完整的计算和故障恢复永远使用原始图。
    int visible = min(18000, pipeCount);
    cout << ",\"context\":[";
    for (int i = 0; i < visible; ++i) {
        if (i) cout << ',';
        printEdge(1 + int(1LL * i * pipeCount / visible));
    }
    cout << "]}";
    return true;
}

bool failPipe(vector<int>& selected, int failed) {
    const auto start = Clock::now();
    int replacement = rerouteAfterFailure(selected, failed);
    long long micros = elapsed(start);
    if (replacement < 0) {
        cout << "{\"error\":\"NOT_ACTIVE\"}";
        return false;
    }
    // 原函数在查找替代管道之前，用剩余树边重建了并查集。
    // 保留这一瞬间的两个片区，供动画查看断口和所有可用跨区管道。
    const int a = findComponentRoot(pipes[failed].endpointA);
    const int b = findComponentRoot(pipes[failed].endpointB);
    cout << "{\"failed\":";
    printEdge(failed);
    cout << ",\"replacement\":";
    if (replacement) printEdge(replacement);
    else cout << "null";
    cout << ",\"micros\":" << micros
         << ",\"weight\":" << calculateTotalWeight(selected)
         << ",\"groups\":" << nodeCount - int(selected.size())
         << ",\"sides\":\"";
    int left=0,right=0;
    for (int i = 1; i <= nodeCount; ++i) {
        int root = findComponentRoot(i);
        left+=root==a;right+=root==b;
        cout << (root == a ? '1' : root == b ? '2' : '0');
    }
    cout << "\",\"sideCounts\":["<<left<<','<<right<<"],\"options\":[";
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
        if(i)cout<<',';
        printEdge(visible[i]);
    }
    cout << "],\"optionCount\":" << count << ",\"roots\":";
    rebuildComponentsFromPipes(selected);
    printRoots();
    cout << '}';
    return true;
}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    ifstream input("graph.csv", ios::binary);
    if (input.peek() == 0xef) {
        char bom[3];
        input.read(bom, 3);
        if (!input || string(bom, 3) != "\xef\xbb\xbf") return 2;
    }
    if (!readPipeNetwork(input, true)) return 2;
    input >> ws;
    if (!input.eof()) return 2;
    input.close();

    const int groups = countInitialComponents();
    int peak = 0;
    auto t = Clock::now();
    auto p = buildPrimForest(peak);
    Plan prim{move(p), elapsed(t), size_t(nodeCount) * sizeof(bool) + size_t(peak) * sizeof(PrimCandidate)};
    prim.bytes += prim.order.size() * sizeof(int);
    t = Clock::now();
    auto k = buildKruskalForest(groups);
    Plan kruskal{move(k), elapsed(t), size_t(2 * nodeCount + pipeCount) * sizeof(int)};
    kruskal.bytes += kruskal.order.size() * sizeof(int);
    if (prim.order.size() != size_t(nodeCount - groups) ||
        kruskal.order.size() != prim.order.size() ||
        calculateTotalWeight(prim.order) != calculateTotalWeight(kruskal.order)) return 3;
    if (!printStudy(prim, kruskal, groups)) return 3;
    cout << '\n' << flush;

    vector<int> active;
    char plan = 0, op;
    while (cin >> op) {
        if (op == 'R') {
            plan = 0;
            fill(isPipeBroken, isPipeBroken + pipeCount + 1, false);
            cout << "{\"reset\":true}";
        } else if (op == 'B') {
            char requested;
            int id;
            if (!(cin >> requested >> id)) return 4;
            if (!plan) active = requested == 'P' ? prim.order : kruskal.order;
            if (plan && plan != requested) cout << "{\"error\":\"RESET_REQUIRED\"}";
            else if (failPipe(active, id)) plan = requested;
        } else return 4;
        cout << '\n' << flush;
    }
    return 0;
}
