// One reactor per Worker. The browser owns the input and copies each result before the next call.
#include "../cpp/study.hpp"
#include <sstream>

namespace {
pulse::Session session;
ostringstream output;
string csv, result;
vector<int> packet;

// Read directly from the buffer filled by JavaScript without a second copy of a large CSV.
struct CsvBuffer : streambuf {
    explicit CsvBuffer(string& text) {
        setg(text.data(), text.data(), text.data() + text.size());
    }
};
}

extern "C" {
char* reserve_csv(int bytes) { csv.resize(bytes); return csv.data(); }
const char* response_data() { result = output.str(); return result.data(); }
int response_size() { return result.size(); }
int* packet_data() { return packet.data(); }
int packet_size() { return packet.size() * sizeof(int); }
void release_packet() { vector<int>().swap(packet); }

int study() {
    {
        CsvBuffer buffer(csv);
        istream input(&buffer);
        if (!pulse::readCsv(input)) return 2;
    }
    string().swap(csv);
    return session.start(output, [](const vector<int>& block) {
        if (!packet.capacity()) packet.reserve(8 * block.size() + nodeCount + 3 * (pipeCount + 1));
        packet.insert(packet.end(), block.begin(), block.end());
    });
}

int change(int mode, int id) {
    output.str("");
    output.clear();
    if (mode == 0) session.reset(output);
    else if (mode == 1 || mode == 2) session.cut(output, mode == 1 ? 'P' : 'K', id);
    else return 1;
    return 0;
}
}
