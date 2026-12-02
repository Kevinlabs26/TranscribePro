/*
 * List PIDs that own render audio sessions (Active or Inactive).
 * SEH is isolated in C-linkage helpers so MSVC allows __try.
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <cstdio>
#include <set>

#pragma comment(lib, "ole32.lib")

static int g_pids[512];
static int g_pid_count = 0;

static void AddPid(DWORD pid) {
    if (!pid || g_pid_count >= 512) return;
    for (int i = 0; i < g_pid_count; ++i) {
        if ((DWORD)g_pids[i] == pid) return;
    }
    g_pids[g_pid_count++] = (int)pid;
}

/* No C++ objects with destructors — safe for __try. */
static void CollectOneSession(IAudioSessionEnumerator* sessions, int index) {
    IAudioSessionControl* control = nullptr;
    IAudioSessionControl2* control2 = nullptr;
    AudioSessionState state = AudioSessionStateExpired;
    DWORD pid = 0;

    __try {
        if (FAILED(sessions->GetSession(index, &control)) || !control) return;
        if (FAILED(control->QueryInterface(__uuidof(IAudioSessionControl2), reinterpret_cast<void**>(&control2))) || !control2) {
            control->Release();
            return;
        }
        if (control2->IsSystemSoundsSession() == S_OK) {
            control2->Release();
            control->Release();
            return;
        }
        if (FAILED(control->GetState(&state))) {
            control2->Release();
            control->Release();
            return;
        }
        if (state != AudioSessionStateActive && state != AudioSessionStateInactive) {
            control2->Release();
            control->Release();
            return;
        }
        if (FAILED(control2->GetProcessId(&pid)) || !pid) {
            control2->Release();
            control->Release();
            return;
        }
        AddPid(pid);
        control2->Release();
        control->Release();
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        if (control2) control2->Release();
        if (control) control->Release();
    }
}

static void CollectFromDevice(IMMDevice* device) {
    if (!device) return;

    IAudioSessionManager2* manager = nullptr;
    HRESULT hr = device->Activate(
        __uuidof(IAudioSessionManager2),
        CLSCTX_ALL,
        nullptr,
        reinterpret_cast<void**>(&manager));
    if (FAILED(hr) || !manager) return;

    IAudioSessionEnumerator* sessions = nullptr;
    hr = manager->GetSessionEnumerator(&sessions);
    if (FAILED(hr) || !sessions) {
        manager->Release();
        return;
    }

    int count = 0;
    hr = sessions->GetCount(&count);
    if (SUCCEEDED(hr) && count > 0) {
        for (int index = 0; index < count; ++index) {
            CollectOneSession(sessions, index);
        }
    }

    sessions->Release();
    manager->Release();
}

static void CollectRole(IMMDeviceEnumerator* devices, ERole role) {
    IMMDevice* device = nullptr;
    __try {
        if (SUCCEEDED(devices->GetDefaultAudioEndpoint(eRender, role, &device)) && device) {
            CollectFromDevice(device);
            device->Release();
            device = nullptr;
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        if (device) device->Release();
    }
}

int main() {
    g_pid_count = 0;
    const HRESULT initHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(initHr) && initHr != RPC_E_CHANGED_MODE) {
        return 2;
    }

    IMMDeviceEnumerator* devices = nullptr;
    if (FAILED(CoCreateInstance(
            __uuidof(MMDeviceEnumerator),
            nullptr,
            CLSCTX_ALL,
            __uuidof(IMMDeviceEnumerator),
            reinterpret_cast<void**>(&devices))) || !devices) {
        if (SUCCEEDED(initHr)) CoUninitialize();
        return 1;
    }

    CollectRole(devices, eConsole);
    CollectRole(devices, eMultimedia);
    CollectRole(devices, eCommunications);
    devices->Release();

    for (int i = 0; i < g_pid_count; ++i) {
        std::printf("%d\n", g_pids[i]);
    }
    std::fflush(stdout);

    if (SUCCEEDED(initHr)) {
        CoUninitialize();
    }
    return 0;
}
