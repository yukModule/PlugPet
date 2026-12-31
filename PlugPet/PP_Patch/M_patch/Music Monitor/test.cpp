#include "m_music.cpp"
#include <cassert>
#include <utility>

namespace {
using State = media::Status;
struct Sessions {
    std::vector<std::pair<const wchar_t *, State>> rows;
    template<class Accept, class Visit>
    bool any_session(Accept accept, Visit visit) const {
        for (const auto &row : rows)
            if (accept(row.first) && visit(row.first, row.second, nullptr)) return true;
        return false;
    }
};

int score;
bool detect(const Sessions &sessions, const wchar_t *audible = nullptr)
{
    return playback_detected(sessions, [&](auto accept) {
        return audible && accept(audible);
    });
}
}

int main(int argc, char **argv)
{
    const auto *plugin = plugin_get_api();
    plugin_host_api h{};
    h.api_version = PLUGIN_API_VERSION;
    h.report_probability = [](void *, const char *mode, int value) {
        assert(!strcmp(mode, "music") && !score);
        score = value;
        return 1;
    };
    assert(plugin->manifest->output_count == 1 && !strcmp(plugin->manifest->outputs[0].id,"music"));
    assert(!plugin->init(&h, "{}") && !plugin->enable());
    if (argc == 2 && !strcmp(argv[1], "--live")) {
        for (int i = 0; i < 3; ++i) {
            score = 0;
            auto start = GetTickCount64();
            plugin->on_analyze(start);
            printf("MusicBee score=%d elapsed=%llu ms\n", score, GetTickCount64()-start);
            Sleep(200);
        }
        plugin->shutdown();
        return 0;
    }
    const Sessions active{{{L"MusicBee.exe",State::Playing}}};
    const Sessions paused{{{L"musicbee.exe",State::Paused}}};
    const Sessions edge{{{L"msedge.exe",State::Playing}}};
    assert(probability == 70 && detect(active) && detect({}, L"MUSICBEE.EXE"));
    assert(!detect({}) && !detect(edge, L"msedge.exe"));
    assert(!detect(paused, L"MusicBee.exe") && !detect({}, L"OtherMusicBee.exe"));
    assert(detect(edge, L"MusicBee.exe"));
    assert(!plugin->reconfigure(R"({"music_exe":" MusicBee.exe; player.exe ","music_prob":82})"));
    assert(probability == 82 && detect(paused, L"PLAYER.EXE"));
    assert(!plugin->reconfigure(R"({"music_exe":"Other.exe","music_prob":0})"));
    assert(!detect(active, L"MusicBee.exe"));
    plugin->on_analyze(0);
    assert(!score);
    assert(!plugin->reconfigure("{}"));
    plugin->disable();
    plugin->on_analyze(0);
    assert(!score);
    plugin->shutdown();
    puts("music tests passed");
}
