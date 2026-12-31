#pragma once
#include <windows.h>
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <wrl/client.h>
#include <vector>

namespace music {
using Microsoft::WRL::ComPtr;

// MinGW only forward-declares IAudioMeterInformation. We use its first method.
// This reads the process's peak level, never microphone or loopback samples.
struct PeakMeter : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE GetPeakValue(float *) = 0;
};
constexpr GUID meterId = {0xc02216f6,0x8c67,0x4b5b,{0x9d,0x00,0xd0,0x08,0xe7,0x3e,0x00,0x64}};

inline bool process_name(DWORD pid, wchar_t (&path)[MAX_PATH])
{
    HANDLE handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!handle) return false;
    DWORD size = MAX_PATH;
    BOOL ok = QueryFullProcessImageNameW(handle, 0, path, &size);
    CloseHandle(handle);
    return ok;
}

// Search every active render device: MusicBee may use a dedicated DAC.
template<class Accept>
bool audio_playing(Accept accept)
{
    ComPtr<IMMDeviceEnumerator> devices;
    ComPtr<IMMDeviceCollection> outputs;
    UINT count = 0;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_INPROC_SERVER,
            IID_PPV_ARGS(devices.GetAddressOf()))) ||
        FAILED(devices->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, outputs.GetAddressOf())) ||
        FAILED(outputs->GetCount(&count))) return false;

    std::vector<ComPtr<PeakMeter>> meters;
    for (UINT i = 0; i < count; ++i) {
        ComPtr<IMMDevice> output;
        ComPtr<IAudioSessionManager2> manager;
        ComPtr<IAudioSessionEnumerator> sessions;
        int total = 0;
        if (FAILED(outputs->Item(i, output.GetAddressOf())) ||
            FAILED(output->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr,
                    reinterpret_cast<void **>(manager.GetAddressOf()))) ||
            FAILED(manager->GetSessionEnumerator(sessions.GetAddressOf())) ||
            FAILED(sessions->GetCount(&total))) continue;
        for (int j = 0; j < total; ++j) {
            ComPtr<IAudioSessionControl> control;
            ComPtr<IAudioSessionControl2> session;
            DWORD pid = 0;
            wchar_t path[MAX_PATH];
            AudioSessionState state;
            if (FAILED(sessions->GetSession(j, control.GetAddressOf())) ||
                FAILED(control->GetState(&state)) || state != AudioSessionStateActive ||
                FAILED(control.As(&session)) || session->GetProcessId(&pid) != S_OK || !pid ||
                !process_name(pid, path)) continue;
            const wchar_t *base = wcsrchr(path, L'\\');
            if (!accept(base ? base + 1 : path)) continue;

            ComPtr<PeakMeter> meter;
            if (SUCCEEDED(control->QueryInterface(meterId, reinterpret_cast<void **>(meter.GetAddressOf()))))
                meters.push_back(meter);
        }
    }
    // Some players keep a silent stream open when paused.
    for (int pass = 0; !meters.empty() && pass < 3; ++pass) {
        if (pass) Sleep(40);
        for (const auto &meter : meters) {
            float peak = 0;
            if (SUCCEEDED(meter->GetPeakValue(&peak)) && peak > 0.00001f) return true;
        }
    }
    return false;
}
} // namespace music
