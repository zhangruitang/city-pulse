/*
城市管网规划与断管重连

直接运行时，先输入 n m，再输入 m 行 u v w。节点从 1 开始编号。
也可以运行 CityPipe.exe graph.csv，文件首行 n,m，后续每行 u,v,w，无表头。
最多 100000 个节点，1000000 条管道，权重为整数。
每条无向管道按读入顺序编号 1 ~ m，同一条管道的两个方向共用编号。

阅读顺序
从文件末尾的 main 看整体流程。第 1 ~ 3 节负责读入、片区划分和初始规划。
第 4 节负责断管重连，第 5 节负责显示结果和交互。

规划完成后输入已选管道编号模拟断裂，可连续操作。
输入 -1 查看当前选边，-2 查看节点所属片区，0 退出。

示例输入
4 5
1 2 1
2 3 2
3 4 3
1 4 10
1 3 4
2
0
初始总权重为 6，断开 2 号管道后用 5 号替换，总权重为 8。
*/

#include <iostream>
#include <algorithm>
#include <queue>
#include <vector>
#include <functional>
#include <fstream>
#include <chrono>
#include <iomanip>
using namespace std;

// 节点和管道从 1 开始编号，对应数组多留一个位置。前向星的边从 0 开始存。
const int MAX_NODE_COUNT = 100000;
const int MAX_PIPE_COUNT = 1000000;

int nodeCount, pipeCount;  // 节点数、无向管道数

// 原始管道表。即使两条管道的端点和权重相同，也能用读入时的编号区分。
struct Pipe {
    int endpointA, endpointB, weight;  // 两端的节点编号，以及铺设这条管道的成本
} pipes[MAX_PIPE_COUNT + 1];  // 每条无向管道只占一项

// 链式前向星。每条管道存两个遍历方向，所以邻接边数组的容量是管道数上限的两倍。
struct AdjacencyEdge {
    int neighborNode;  // 沿这条边到达的节点
    int nextEdgeIndex;  // 同一起点的下一条邻接边下标，-1 表示链尾
    int pipeId;  // 实际管道编号，通过 pipes[pipeId] 查询权重
} adjacencyEdges[2 * MAX_PIPE_COUNT];

int firstEdgeIndex[MAX_NODE_COUNT + 1];  // 每个节点的第一条邻接边下标，-1 表示没有邻边
int adjacencyEdgeCount;  // 已存入的有向边数，也是下一条边的写入下标
// 并查集只记录当前计算中的连通关系。parentNode 存父节点，componentRank 是合并时使用的秩。
// 并查集中的父子关系不能用来还原实际选中的管道，选边结果单独保存为编号列表。
int parentNode[MAX_NODE_COUNT + 1], componentRank[MAX_NODE_COUNT + 1];
bool isNodeVisited[MAX_NODE_COUNT + 1];  // Prim 专用，节点正式加入生成森林时才标记
bool isPipeBroken[MAX_PIPE_COUNT + 1];  // 故障记录独立于原始管道表，连续断管时永久排除故障管道

// ==================== 1. 读取管道，建立无向图 ====================
// pipes[pipeId] 是一条实际管道，前向星的两条反向边共用这个编号。
void resetAdjacencyList() {
    fill(firstEdgeIndex, firstEdgeIndex + MAX_NODE_COUNT + 1, -1);
    adjacencyEdgeCount = 0;
}

void addDirectedEdge(int fromNode, int toNode, int pipeId) {
    adjacencyEdges[adjacencyEdgeCount].neighborNode = toNode;
    adjacencyEdges[adjacencyEdgeCount].pipeId = pipeId;
    // 头插法。新边先接上原来的第一条边，再把起点的入口改为新边下标。
    adjacencyEdges[adjacencyEdgeCount].nextEdgeIndex = firstEdgeIndex[fromNode];
    firstEdgeIndex[fromNode] = adjacencyEdgeCount++;
}

// 两种输入使用相同的字段顺序，区别只有分隔符。每读一条就直接建图。
bool readPipeNetwork(istream& input, bool isCsv) {
    resetAdjacencyList();
    char firstComma;
    if (isCsv) {
        if (!(input >> nodeCount >> firstComma >> pipeCount) || firstComma != ',') {
            return false;
        }
    } else {
        input >> nodeCount >> pipeCount;
    }

    if (!input || nodeCount < 1 || nodeCount > MAX_NODE_COUNT ||
        pipeCount < 0 || pipeCount > MAX_PIPE_COUNT) {
        return false;
    }

    for (int pipeId = 1; pipeId <= pipeCount; pipeId++) {
        int endpointA, endpointB, weight;
        if (isCsv) {
            char secondComma;
            if (!(input >> endpointA >> firstComma >> endpointB >> secondComma >> weight) ||
                firstComma != ',' || secondComma != ',') {
                return false;
            }
        } else {
            input >> endpointA >> endpointB >> weight;
        }

        if (!input || endpointA < 1 || endpointA > nodeCount ||
            endpointB < 1 || endpointB > nodeCount) {
            return false;
        }
        // 示例中 1 号管道连接节点 1 和 2，两个方向都指向 pipes[1]。
        pipes[pipeId] = {endpointA, endpointB, weight};
        addDirectedEdge(endpointA, endpointB, pipeId);
        addDirectedEdge(endpointB, endpointA, pipeId);
    }
    return true;
}

// ==================== 2. 并查集与片区划分 ====================
// 按秩合并 + 路径压缩
// 每次独立计算前先重置，最初每个节点都是一个单独的片区。
void resetDisjointSet() {
    for (int nodeId = 1; nodeId <= nodeCount; nodeId++) {
        parentNode[nodeId] = nodeId;
        componentRank[nodeId] = 0;
    }
}

int findComponentRoot(int nodeId) {
    if (parentNode[nodeId] == nodeId) {
        return nodeId;
    }
    // 路径压缩。递归返回时，让沿途节点直接指向根，后续查找就能少走几步。
    parentNode[nodeId] = findComponentRoot(parentNode[nodeId]);
    return parentNode[nodeId];
}

// 仅当两个节点原本属于不同片区时才合并并返回 true。Kruskal 据此决定是否选中管道。
bool mergeComponents(int nodeA, int nodeB) {
    int rootA = findComponentRoot(nodeA);
    int rootB = findComponentRoot(nodeB);

    if (rootA == rootB) {
        return false;
    }

    // 把秩较小的根接到秩较大的根下。只有两边秩相等时，新根的秩才加 1。
    if (componentRank[rootA] > componentRank[rootB]) {
        parentNode[rootB] = rootA;
    } else if (componentRank[rootA] < componentRank[rootB]) {
        parentNode[rootA] = rootB;
    } else {
        parentNode[rootB] = rootA;
        componentRank[rootA]++;
    }

    return true;
}

// 原图中的每次有效合并都会使片区数减少 1，孤立节点也各算一个片区。
int countInitialComponents() {
    resetDisjointSet();
    int componentCount = nodeCount;
    for (int pipeId = 1; pipeId <= pipeCount; pipeId++) {
        const Pipe& pipe = pipes[pipeId];
        if (mergeComponents(pipe.endpointA, pipe.endpointB)) {
            componentCount--;
        }
    }
    return componentCount;
}

// 根据给定的树边恢复片区关系。只遍历选中的管道，不重新规划。
void rebuildComponentsFromPipes(const vector<int>& selectedPipeIds) {
    resetDisjointSet();
    for (int pipeId : selectedPipeIds) {
        mergeComponents(pipes[pipeId].endpointA, pipes[pipeId].endpointB);
    }
}

// ==================== 3. 最小生成树与最小生成森林 ====================
// 前向星下标从 0 开始，管道编号从 1 开始。-1 表示不存在对应的邻接边。
struct PrimCandidate {
    int weight;
    int edgeIndex;

    // 配合下方的 greater 构成最小堆。权重相同时按前向星下标决定出堆顺序。
    bool operator>(const PrimCandidate& other) const {
        if (weight != other.weight) {
            return weight > other.weight;
        }
        return edgeIndex > other.edgeIndex;
    }
};

// 返回选中的管道编号。peakHeapSize 记录堆中同时存在的最多候选项数，用于估算空间。
vector<int> buildPrimForest(int& peakHeapSize) {
    vector<int> selectedPipeIds;
    peakHeapSize = 0;
    fill(isNodeVisited, isNodeVisited + nodeCount + 1, false);
    priority_queue<
        PrimCandidate,
        vector<PrimCandidate>,
        greater<PrimCandidate>
    > candidateEdges;

    // 堆清空说明当前片区已经处理完。外层循环继续寻找新片区，孤立点也会被访问。
    for (int startNode = 1; startNode <= nodeCount; startNode++) {
        if (isNodeVisited[startNode]) {
            continue;
        }

        // 每个片区重新选起点，-1 表示起点没有入边。
        candidateEdges.push({0, -1});
        while (!candidateEdges.empty()) {
            peakHeapSize = max(peakHeapSize, (int)candidateEdges.size());
            int incomingEdgeIndex = candidateEdges.top().edgeIndex;
            candidateEdges.pop();

            int currentNode = startNode;
            if (incomingEdgeIndex != -1) {
                currentNode = adjacencyEdges[incomingEdgeIndex].neighborNode;
            }
            // 多条候选边可能指向同一个节点。等待出堆期间，终点可能已由另一条边接入。
            if (isNodeVisited[currentNode]) {
                continue;
            }

            // 首次到达才收下这条入边。每个片区的起点没有入边，因此不计入选边名单。
            isNodeVisited[currentNode] = true;
            if (incomingEdgeIndex != -1) {
                selectedPipeIds.push_back(adjacencyEdges[incomingEdgeIndex].pipeId);
            }

            // 沿当前节点的邻接链向后走，只把通往未访问节点的边加入候选堆。
            for (int edgeIndex = firstEdgeIndex[currentNode]; edgeIndex != -1;
                 edgeIndex = adjacencyEdges[edgeIndex].nextEdgeIndex) {
                int neighborNode = adjacencyEdges[edgeIndex].neighborNode;
                int pipeId = adjacencyEdges[edgeIndex].pipeId;
                if (!isNodeVisited[neighborNode]) {
                    candidateEdges.push({pipes[pipeId].weight, edgeIndex});
                }
            }
        }
    }
    return selectedPipeIds;
}

bool comparePipesByWeightThenId(int firstPipeId, int secondPipeId) {
    if (pipes[firstPipeId].weight == pipes[secondPipeId].weight) {
        return firstPipeId < secondPipeId;
    }
    return pipes[firstPipeId].weight < pipes[secondPipeId].weight;
}

// 只排序编号，不改变管道表。两种算法各自返回选边名单。
vector<int> buildKruskalForest(int componentCount) {
    vector<int> selectedPipeIds;
    // 排序数组的位置从 0 开始，存放的实际管道编号从 1 开始。
    vector<int> sortedPipeIds(pipeCount);
    for (int position = 0; position < pipeCount; position++) {
        sortedPipeIds[position] = position + 1;
    }
    sort(sortedPipeIds.begin(), sortedPipeIds.end(), comparePipesByWeightThenId);

    // 前面统计片区时合并了所有候选管道。这里重新开始，只合并 Kruskal 选中的管道。
    resetDisjointSet();
    for (int pipeId : sortedPipeIds) {
        const Pipe& pipe = pipes[pipeId];
        if (mergeComponents(pipe.endpointA, pipe.endpointB)) {
            selectedPipeIds.push_back(pipeId);
            // 每个片区有 k 个节点就选 k - 1 条边，所有片区合计需要节点数减去片区数。
            if ((int)selectedPipeIds.size() == nodeCount - componentCount) {
                break;
            }
        }
    }
    return selectedPipeIds;
}

long long calculateTotalWeight(const vector<int>& selectedPipeIds) {
    // 单条管道权重用 int 保存，多条相加可能超出 int 的范围。
    long long weightSum = 0;
    for (int pipeId : selectedPipeIds) {
        weightSum += pipes[pipeId].weight;
    }
    return weightSum;
}

// ==================== 4. 指定管道断裂后的重连 ====================
// 断口的两个端点分属不同片区。只考虑能直接连接这两个片区的管道。
// 其余已选边的两端必在同一片区，因此不需要额外维护选中标记。
int findCheapestReplacement(const vector<int>& remainingPipeIds, int failedPipeId) {
    // 并查集无法直接撤销一次合并。用剩余树边重建片区，故障管道的两端就分别代表断口两侧。
    rebuildComponentsFromPipes(remainingPipeIds);
    const Pipe& failedPipe = pipes[failedPipeId];
    int leftComponent = findComponentRoot(failedPipe.endpointA);
    int rightComponent = findComponentRoot(failedPipe.endpointB);
    int bestPipeId = 0;  // 有效编号从 1 开始，0 表示还没找到可用管道

    // 按编号扫描原始管道表，同权时优先选编号小的管道。
    for (int pipeId = 1; pipeId <= pipeCount; pipeId++) {
        if (isPipeBroken[pipeId]) {
            continue;
        }
        int componentA = findComponentRoot(pipes[pipeId].endpointA);
        int componentB = findComponentRoot(pipes[pipeId].endpointB);
        // 无向管道的端点顺序可以互换。原图可能有多个片区，必须恰好连接本次断口的两侧。
        bool connectsBothSides =
            (componentA == leftComponent && componentB == rightComponent) ||
            (componentA == rightComponent && componentB == leftComponent);
        if (connectsBothSides &&
            (bestPipeId == 0 || pipes[pipeId].weight < pipes[bestPipeId].weight)) {
            bestPipeId = pipeId;
        }
    }
    return bestPipeId;
}

// 返回新管道编号。0 表示无法重连，-1 表示未选中该管道，当前方案不变。
int rerouteAfterFailure(vector<int>& selectedPipeIds, int failedPipeId) {
    auto failedPipePosition =
        std::find(selectedPipeIds.begin(), selectedPipeIds.end(), failedPipeId);
    if (failedPipePosition == selectedPipeIds.end()) {
        return -1;
    }

    // 先标记故障再寻找替代，避免重新选中刚断开的管道。历史故障也会一直保留。
    isPipeBroken[failedPipeId] = true;
    selectedPipeIds.erase(failedPipePosition);

    // 其余树边全部保留。由割性质，补上跨越断口的最轻边即可恢复最优性。
    int replacementPipeId = findCheapestReplacement(selectedPipeIds, failedPipeId);
    // 找不到替代时仍保留本次断管结果，后续操作将从分裂后的森林继续。
    if (replacementPipeId != 0) {
        selectedPipeIds.push_back(replacementPipeId);
    }
    return replacementPipeId;
}

// ==================== 5. 规划结果与断管模拟 ====================
void printSelectedPipes(const vector<int>& selectedPipeIds) {
    cout << "管道编号\t起点\t终点\t权重\n";
    for (int pipeId : selectedPipeIds) {
        cout << pipeId << '\t' << pipes[pipeId].endpointA << '\t'
             << pipes[pipeId].endpointB << '\t' << pipes[pipeId].weight << '\n';
    }
}

void printNodeComponents(const vector<int>& selectedPipeIds) {
    // 重连可能改变了片区关系。按当前名单重新计算，代表节点相同的节点属于同一片区。
    rebuildComponentsFromPipes(selectedPipeIds);
    cout << "节点\t片区代表节点\n";
    for (int nodeId = 1; nodeId <= nodeCount; nodeId++) {
        cout << nodeId << '\t' << findComponentRoot(nodeId) << '\n';
    }
}

bool planInitialNetwork(vector<int>& activePipeIds) {
    using namespace chrono;
    int componentCount = countInitialComponents();
    cout << "节点数 " << nodeCount << "，管道数 " << pipeCount << "，片区数 " << componentCount << '\n';

    int peakHeapSize;
    // 两段计时分别覆盖各自的选边过程，Kruskal 包含排序耗时。读图、统计片区和结果校验单独进行。
    auto primStart = steady_clock::now();
    vector<int> primPipeIds = buildPrimForest(peakHeapSize);
    auto kruskalStart = steady_clock::now();
    vector<int> kruskalPipeIds = buildKruskalForest(componentCount);
    auto kruskalEnd = steady_clock::now();

    long long primWeight = calculateTotalWeight(primPipeIds);
    long long kruskalWeight = calculateTotalWeight(kruskalPipeIds);
    double primTimeMs = duration<double, milli>(kruskalStart - primStart).count();
    double kruskalTimeMs = duration<double, milli>(kruskalEnd - kruskalStart).count();

    // 只估算主要辅助结构的有效数据量，不含共用的图、容器预留空间和系统开销。
    size_t primAuxiliaryBytes = nodeCount * sizeof(bool)
                              + peakHeapSize * sizeof(PrimCandidate)
                              + primPipeIds.size() * sizeof(int);
    size_t kruskalAuxiliaryBytes = (2 * nodeCount + pipeCount) * sizeof(int)
                                 + kruskalPipeIds.size() * sizeof(int);

    cout << fixed << setprecision(2);
    cout << "算法\t选边数\t总权重\t耗时(ms)\t辅助空间估算(KiB)\n";
    cout << "Prim\t" << primPipeIds.size() << '\t' << primWeight << '\t'
         << primTimeMs << "\t\t" << primAuxiliaryBytes / 1024.0 << '\n';
    cout << "Kruskal\t" << kruskalPipeIds.size() << '\t' << kruskalWeight << '\t'
         << kruskalTimeMs << "\t\t" << kruskalAuxiliaryBytes / 1024.0 << '\n';

    // 每个片区各有一棵树。允许同权管道的选择不同，只核对选边数和总权重。
    const size_t expectedPipeCount = nodeCount - componentCount;
    if (primPipeIds.size() != expectedPipeCount ||
        kruskalPipeIds.size() != expectedPipeCount ||
        primWeight != kruskalWeight) {
        return false;
    }

    // 核对通过后，将 Kruskal 的管道编号列表交给断管模拟。swap 直接交换两个列表的内容。
    activePipeIds.swap(kruskalPipeIds);
    fill(isPipeBroken, isPipeBroken + pipeCount + 1, false);
    return true;
}

void simulatePipeFailures(vector<int>& selectedPipeIds) {
    cout << "\n输入已选管道编号模拟断裂，-1 查看选边，-2 查看片区，0 退出。\n";
    cin.tie(&cout);  // 恢复交互输入时的自动刷新
    int command;
    while (cin >> command && command != 0) {
        if (command == -1) {
            printSelectedPipes(selectedPipeIds);
        } else if (command == -2) {
            printNodeComponents(selectedPipeIds);
        } else {
            int failedPipeId = command;
            int replacementPipeId = rerouteAfterFailure(selectedPipeIds, failedPipeId);
            if (replacementPipeId == -1) {
                cout << "该管道不在当前方案中。\n";
                continue;
            }
            cout << "断开 " << failedPipeId << " 号管道，";
            if (replacementPipeId == 0) {
                cout << "没有可用的替代管道，无法恢复原有连通性。\n";
            } else {
                cout << "改用 " << replacementPipeId << " 号管道。\n";
            }
            // 当前方案始终是一片森林。重连成功时边数不变，无法重连时少一条边、多一个片区。
            int componentCount = nodeCount - (int)selectedPipeIds.size();
            cout << "当前总权重 " << calculateTotalWeight(selectedPipeIds)
                 << "，片区数 " << componentCount << '\n';
        }
    }
}

int main(int argc, char* argv[]) {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    // 第一步，读入候选管道，建立无向图。
    ifstream networkFile;
    bool useCsvFile = argc > 1;
    if (useCsvFile) {
        networkFile.open(argv[1]);
    } else {
        cout << "请输入节点数和管道数，再逐行输入两个端点和权重。\n" << flush;
    }
    istream& input = useCsvFile ? networkFile : cin;
    if (!readPipeNetwork(input, useCsvFile)) {
        cerr << "管网读取失败，请检查输入格式和数据范围。\n";
        return 1;
    }

    // 第二步，判断连通性，运行两种算法并核对结果。
    // 这份名单贯穿初始规划和所有断管操作，查看选边、统计权重都以它为准。
    vector<int> activePipeIds;
    if (!planInitialNetwork(activePipeIds)) {
        cerr << "选中管道数量或总权重校验失败。\n";
        return 1;
    }

    // 第三步，查看初始管网的选边结果。
    cout << "校验通过，采用 Kruskal 的";
    cout << ((int)activePipeIds.size() == nodeCount - 1 ? "最小生成树" : "最小生成森林") << "。\n";
    // 大图默认只显示统计结果，输入 -1 仍可查看全部选中管道。
    if (activePipeIds.size() <= 20) {
        printSelectedPipes(activePipeIds);
    }

    // 第四步，每次断管都在上一次的结果上继续处理。
    simulatePipeFailures(activePipeIds);
    return 0;
}
