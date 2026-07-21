import AVFoundation
import Foundation

private func makeMicrophoneError(_ message: String) -> NSError {
    NSError(
        domain: "DesignOSAudioCaptureAgent",
        code: -1,
        userInfo: [NSLocalizedDescriptionKey: message]
    )
}

private func ensureMicrophonePermission() throws {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized:
        return
    case .notDetermined:
        let semaphore = DispatchSemaphore(value: 0)
        var granted = false
        AVCaptureDevice.requestAccess(for: .audio) { nextGranted in
            granted = nextGranted
            semaphore.signal()
        }
        semaphore.wait()
        if granted {
            return
        }
        throw makeMicrophoneError("microphone_permission_denied")
    case .denied, .restricted:
        throw makeMicrophoneError("microphone_permission_denied")
    @unknown default:
        throw makeMicrophoneError("microphone_permission_unknown")
    }
}

public final class MicrophoneCapture {
    private let writer: FrameWriter
    private let resampler = PcmResampler()
    private let engine = AVAudioEngine()

    public init(writer: FrameWriter) {
        self.writer = writer
    }

    public func start() throws {
        try ensureMicrophonePermission()

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)

        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [writer, resampler] buffer, _ in
            guard let pcm = resampler.convert(buffer), !pcm.isEmpty else {
                return
            }
            let frame = AudioFrame(
                source: .microphone,
                timestampMs: UInt64(Date().timeIntervalSince1970 * 1000),
                pcm16: pcm
            )
            writer.write(frame)
        }

        engine.prepare()
        try engine.start()
    }

    public func stop() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }
}
