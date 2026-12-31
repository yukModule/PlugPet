#pragma once

#include <windows.h>
#include <roapi.h>
#include <asyncinfo.h>
#include <wrl/client.h>
#include <wrl/wrappers/corewrappers.h>
#include <cwchar>

namespace media {
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::Wrappers::HString;
using Microsoft::WRL::Wrappers::HStringReference;

// MinGW lacks Windows.Media.Control.h. Declare just the leading ABI methods
// we use from Windows.Media.winmd, in metadata order. All queries are read-only.
template<class T> struct Operation : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE put_Completed(IUnknown *) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Completed(IUnknown **) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetResults(T **) = 0;
};
struct Properties : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Title(HSTRING *) = 0;
};
enum class Status : int { Playing = 4, Paused = 5 };
struct Playback : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Controls(IInspectable **) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_PlaybackStatus(Status *) = 0;
};
struct Session : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_SourceAppUserModelId(HSTRING *) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryGetMediaPropertiesAsync(Operation<Properties> **) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetTimelineProperties(IInspectable **) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPlaybackInfo(Playback **) = 0;
};
struct Sessions : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE GetAt(UINT32, Session **) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Size(UINT32 *) = 0;
};
struct Manager : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE GetCurrentSession(Session **) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetSessions(Sessions **) = 0;
};
struct ManagerStatics : IInspectable {
    virtual HRESULT STDMETHODCALLTYPE RequestAsync(Operation<Manager> **) = 0;
};
constexpr GUID managerStaticsId = {0x2050c4ee,0x11a0,0x57de,{0xae,0xd7,0xc9,0x7c,0x70,0x33,0x82,0x45}};

// The host waits up to 3 seconds for all analyzers. Share a short deadline
// across session discovery and all metadata queries, never wait on the key hook.
template<class T> bool finish(Operation<T> *op, T **result, ULONGLONG deadline)
{
    ComPtr<IAsyncInfo> info;
    if (!op || FAILED(op->QueryInterface(IID_PPV_ARGS(info.GetAddressOf())))) return false;
    AsyncStatus status;
    while (SUCCEEDED(info->get_Status(&status))) {
        if (status != Started) return status == Completed && SUCCEEDED(op->GetResults(result)) && *result;
        if (GetTickCount64() >= deadline) {
            info->Cancel();
            break;
        }
        Sleep(5);
    }
    return false;
}

inline bool same_app(const wchar_t *app, const wchar_t *exe)
{
    if (!app || !*app || !exe || !*exe) return false;
    const wchar_t *base = wcsrchr(app, L'\\');
    if (base) app = base + 1;
    if (!_wcsicmp(app, exe)) return true;
    // Some browsers use a registered AppUserModelID instead of the exe name.
    return (!_wcsicmp(exe, L"msedge.exe") && !_wcsicmp(app, L"MSEdge")) ||
           (!_wcsicmp(exe, L"chrome.exe") && !_wcsicmp(app, L"Chrome"));
}

inline bool matches_playback(Status status, const wchar_t *window, const wchar_t *title)
{
    if (status != Status::Playing || !window || !title || !*title) return false;
    return FindStringOrdinal(FIND_FROMSTART, window, -1, title, -1, TRUE) >= 0;
}

class PlaybackSessions {
    HRESULT initialized = RoInitialize(RO_INIT_MULTITHREADED);
    const ULONGLONG deadline = GetTickCount64() + 900;
    ComPtr<Sessions> sessions;
    UINT32 count = 0;

public:
    PlaybackSessions()
    {
        if (FAILED(initialized) && initialized != RPC_E_CHANGED_MODE) return;
        HStringReference name(L"Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager");
        ComPtr<ManagerStatics> factory;
        ComPtr<Operation<Manager>> pending;
        ComPtr<Manager> manager;
        if (SUCCEEDED(RoGetActivationFactory(name.Get(), managerStaticsId,
                                             reinterpret_cast<void **>(factory.GetAddressOf()))) &&
            SUCCEEDED(factory->RequestAsync(pending.GetAddressOf())) &&
            finish(pending.Get(), manager.GetAddressOf(), deadline) &&
            SUCCEEDED(manager->GetSessions(sessions.GetAddressOf())) && sessions) {
            sessions->get_Size(&count);
        }
    }
    PlaybackSessions(const PlaybackSessions &) = delete;
    PlaybackSessions &operator=(const PlaybackSessions &) = delete;
    ~PlaybackSessions()
    {
        sessions.Reset();
        if (SUCCEEDED(initialized)) RoUninitialize();
    }

    // Applications with their own identity can be recognized without reading
    // track metadata. The visitor may stop after a matching session.
    template<class Accept, class Visit>
    bool any_session(Accept accept, Visit visit) const
    {
        for (UINT32 i = 0; i < count && GetTickCount64() < deadline; ++i) {
            ComPtr<Session> session;
            HString app;
            ComPtr<Playback> playback;
            Status status{};
            if (FAILED(sessions->GetAt(i, session.GetAddressOf())) || !session ||
                FAILED(session->get_SourceAppUserModelId(app.GetAddressOf())) ||
                !accept(app.GetRawBuffer(nullptr)) ||
                FAILED(session->GetPlaybackInfo(playback.GetAddressOf())) || !playback ||
                FAILED(playback->get_PlaybackStatus(&status))) continue;

            if (visit(app.GetRawBuffer(nullptr), status, session.Get())) return true;
        }
        return false;
    }

    bool playing(const wchar_t *exe, const wchar_t *windowTitle) const
    {
        if (!windowTitle || !*windowTitle) return false;
        return any_session([&](const wchar_t *app) { return same_app(app, exe); },
                           [&](const wchar_t *, Status status, Session *session) {
            if (status != Status::Playing) return false;
            // Edge can label a video as Music. Match the active page instead of
            // trusting PlaybackType or counting playback in a background tab.
            ComPtr<Operation<Properties>> pending;
            ComPtr<Properties> props;
            HString title;
            return SUCCEEDED(session->TryGetMediaPropertiesAsync(pending.GetAddressOf())) &&
                finish(pending.Get(), props.GetAddressOf(), deadline) &&
                SUCCEEDED(props->get_Title(title.GetAddressOf())) &&
                matches_playback(status, windowTitle, title.GetRawBuffer(nullptr));
        });
    }
};
} // namespace media
