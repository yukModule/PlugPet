#include "m_watching.cpp"
#include <cassert>

static int reported = 0;

int main(int argc, char **argv)
{
    plugin_host_api host{};
    host.api_version = PLUGIN_API_VERSION;
    host.report_probability = [](void *, const char *mode, int value) {
        assert(!strcmp(mode, "watching") && !reported);
        reported = value;
        return 1;
    };
    assert(plugin_init(&host, "{}") == 0);
    if (argc == 2 && !strcmp(argv[1], "--live")) {
        plugin_enable();
        for (int i = 0; i < 3; ++i) {
            reported = 0;
            auto start = GetTickCount64();
            plugin_on_analyze(0);
            printf("visible screens=%d, watching=%d, elapsed=%llu ms\n",
                GetSystemMetrics(SM_CMONITORS), reported, GetTickCount64() - start);
            Sleep(250);
        }
        plugin_disable();
        plugin_shutdown();
        return 0;
    }

    assert(!score("chrome.exe", false));
    assert(score("msedge.exe", true) == 80);
    assert(score("firefox.exe", true) == 80);
    assert(!score("unknown.exe", false));
    assert(score("unknown.exe", true) == 60);
    assert(score("vlc.exe", false) == 95);
    assert(!score(nullptr, true) && !score("", true));
    plugin_reconfigure(R"({"prob_browser":68,"watch_exe":"chrome.exe","prob_fullscreen":0})");
    assert(!score("chrome.exe", false));
    assert(score("chrome.exe", true) == 68);
    assert(!score("unknown.exe", true));

    assert(media::same_app(L"msedge.exe", L"msedge.exe"));
    assert(media::same_app(L"MSEdge", L"msedge.exe"));
    assert(!media::same_app(L"chrome.exe", L"msedge.exe"));
    assert(media::matches_playback(media::Status::Playing, L"Test movie - Microsoft Edge", L"Test movie"));
    assert(!media::matches_playback(media::Status::Playing, L"Unrelated webpage - Microsoft Edge", L"Test movie"));
    assert(!media::matches_playback(media::Status::Playing, L"Unrelated webpage - Microsoft Edge", L""));
    assert(!media::matches_playback(media::Status::Paused, L"Test movie - Microsoft Edge", L"Test movie"));
    const RECT monitor{0, -1080, 1920, 0};
    assert(video::matches_screen({0, -1080}, {1920, 0}, monitor));
    assert(!video::matches_screen({0, -1080}, {1920, -40}, monitor));
    assert(!video::matches_screen({-8, -1088}, {1928, 8}, monitor));
    plugin_enable();
    host.is_fullscreen = [](void *) { return 1; };
    host.get_foreground = [](void *, plugin_foreground *fg) {
        strcpy(fg->exe, "mpv.exe");
        return 1;
    };
    plugin_reconfigure("{}");
    plugin_on_analyze(0);
    assert(reported == 95);
    reported = 0;
    plugin_disable();
    plugin_on_analyze(0);
    assert(!reported);
    plugin_shutdown();
    puts("watching tests passed");
}
