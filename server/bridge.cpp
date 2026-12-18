// 本机版通过标准输入接收断管和重置指令，每次返回一行 JSON。
#include "../cpp/study.hpp"

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    ifstream input("graph.csv", ios::binary);
    if (!pulse::readCsv(input)) return 2;
    input.close();

    pulse::Session session;
    ofstream packet;
    if (nodeCount > 100000) packet.open("study.bin", ios::binary);
    int status = session.start(cout, [&](const vector<int>& block) {
        if (!block.empty()) packet.write(reinterpret_cast<const char*>(block.data()), block.size() * sizeof(int));
    });
    if (status) return status;
    if (packet.is_open()) packet.close();
    if (!packet) return 3;
    cout << '\n' << flush;

    char op;
    while (cin >> op) {
        if (op == 'R') session.reset(cout);
        else if (op == 'B') {
            char requested;
            int id;
            if (!(cin >> requested >> id)) return 4;
            session.cut(cout, requested, id);
        } else return 4;
        cout << '\n' << flush;
    }
    return 0;
}
