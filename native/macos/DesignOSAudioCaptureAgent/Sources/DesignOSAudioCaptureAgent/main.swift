import DesignOSAudioCaptureAgentCore
import Foundation

let writer = FrameWriter()
let requestedSources = Set(CommandLine.arguments.dropFirst())
let wantsMicrophone = requestedSources.isEmpty || requestedSources.contains("microphone")
let wantsSystem = requestedSources.isEmpty || requestedSources.contains("system")

let microphone = MicrophoneCapture(writer: writer)
let systemAudio = SystemAudioTap(writer: writer)

func stopAndExit(_ signal: Int32) -> Never {
    microphone.stop()
    systemAudio.stop()
    exit(signal)
}

signal(SIGTERM) { signal in
    stopAndExit(signal)
}
signal(SIGINT) { signal in
    stopAndExit(signal)
}

do {
    if wantsMicrophone {
        try microphone.start()
        fputs("microphone_ready\n", stderr)
    }

    if wantsSystem {
        try systemAudio.start()
    }

    RunLoop.current.run()
} catch {
    fputs("\(error.localizedDescription)\n", stderr)
    stopAndExit(1)
}
