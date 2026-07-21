import CoreAudio
import AVFoundation
import Foundation

struct AggregateDeviceDescription {
    let uid: String
    let name: String
    let tapUID: String

    func dictionary() -> [String: Any] {
        [
            kAudioAggregateDeviceUIDKey: uid,
            kAudioAggregateDeviceNameKey: name,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceTapAutoStartKey: false,
            kAudioAggregateDeviceTapListKey: [
                [
                    kAudioSubTapUIDKey: tapUID,
                    kAudioSubTapDriftCompensationKey: true
                ]
            ]
        ]
    }
}

private func makeAgentError(_ message: String, status: OSStatus? = nil) -> NSError {
    let suffix = status.map { ":\($0)" } ?? ""
    return NSError(
        domain: "DesignOSAudioCaptureAgent",
        code: Int(status ?? -1),
        userInfo: [NSLocalizedDescriptionKey: "\(message)\(suffix)"]
    )
}

private func check(_ status: OSStatus, _ message: String) throws {
    guard status == noErr else {
        throw makeAgentError(message, status: status)
    }
}

private func readTapUID(_ tapId: AudioObjectID) throws -> String {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioTapPropertyUID,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var size: UInt32 = 0
    try check(AudioObjectGetPropertyDataSize(tapId, &address, 0, nil, &size), "system_audio_tap_uid_size_failed")

    var value: Unmanaged<CFString>?
    try check(
        AudioObjectGetPropertyData(tapId, &address, 0, nil, &size, &value),
        "system_audio_tap_uid_failed"
    )
    guard let value else {
        throw makeAgentError("system_audio_tap_uid_missing")
    }
    return value.takeRetainedValue() as String
}

private func readTapFormat(_ tapId: AudioObjectID) throws -> AudioStreamBasicDescription {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioTapPropertyFormat,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    var format = AudioStreamBasicDescription()
    try check(
        AudioObjectGetPropertyData(tapId, &address, 0, nil, &size, &format),
        "system_audio_tap_format_failed"
    )
    return format
}

private func makePCMBuffer(from inputData: UnsafePointer<AudioBufferList>, format: AVAudioFormat) -> AVAudioPCMBuffer? {
    let first = inputData.pointee.mBuffers
    guard let source = first.mData, first.mDataByteSize > 0 else {
        return nil
    }

    let bytesPerFrame = max(Int(format.streamDescription.pointee.mBytesPerFrame), 1)
    let frameLength = AVAudioFrameCount(Int(first.mDataByteSize) / bytesPerFrame)
    guard frameLength > 0, let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameLength) else {
        return nil
    }
    output.frameLength = frameLength

    let destination = output.mutableAudioBufferList.pointee.mBuffers.mData
    guard let destination else {
        return nil
    }
    memcpy(destination, source, Int(first.mDataByteSize))
    output.mutableAudioBufferList.pointee.mBuffers.mDataByteSize = first.mDataByteSize
    return output
}

public final class SystemAudioTap {
    private let writer: FrameWriter
    private let resampler = PcmResampler()
    private let queue = DispatchQueue(label: "com.designos.audio-capture.system-tap")
    private var tapId = AudioObjectID(0)
    private var aggregateDeviceId = AudioObjectID(0)
    private var ioProcId: AudioDeviceIOProcID?

    public init(writer: FrameWriter) {
        self.writer = writer
    }

    public func start() throws {
        if #available(macOS 14.2, *) {
            let excludedProcesses = try Self.currentProcessObjectIds()
            let description = CATapDescription(monoGlobalTapButExcludeProcesses: excludedProcesses)
            description.name = "DesignOS System Audio"
            description.isPrivate = true
            description.muteBehavior = CATapMuteBehavior.unmuted

            var nextTapId = AudioObjectID(0)
            try check(AudioHardwareCreateProcessTap(description, &nextTapId), "system_audio_tap_failed")
            tapId = nextTapId

            let tapUID = try readTapUID(nextTapId)
            var inputFormat = try readTapFormat(nextTapId)
            guard let avInputFormat = AVAudioFormat(streamDescription: &inputFormat) else {
                throw makeAgentError("system_audio_tap_format_unsupported")
            }

            let aggregateDescription = AggregateDeviceDescription(
                uid: "com.designos.audio-capture.system.\(UUID().uuidString)",
                name: "DesignOS System Audio Capture",
                tapUID: tapUID
            ).dictionary() as CFDictionary
            var nextAggregateDeviceId = AudioObjectID(0)
            try check(
                AudioHardwareCreateAggregateDevice(aggregateDescription, &nextAggregateDeviceId),
                "system_audio_aggregate_device_failed"
            )
            aggregateDeviceId = nextAggregateDeviceId

            let ioBlock: AudioDeviceIOBlock = { [writer, resampler] _, inputData, _, _, _ in
                guard let buffer = makePCMBuffer(from: inputData, format: avInputFormat),
                      let pcm = resampler.convert(buffer),
                      !pcm.isEmpty
                else {
                    return
                }

                writer.write(AudioFrame(
                    source: .system,
                    timestampMs: UInt64(Date().timeIntervalSince1970 * 1000),
                    pcm16: pcm
                ))
            }

            var nextIOProcId: AudioDeviceIOProcID?
            try check(
                AudioDeviceCreateIOProcIDWithBlock(&nextIOProcId, nextAggregateDeviceId, queue, ioBlock),
                "system_audio_ioproc_failed"
            )
            ioProcId = nextIOProcId

            try check(AudioDeviceStart(nextAggregateDeviceId, nextIOProcId), "system_audio_start_failed")
            fputs("system_audio_tap_ready\n", stderr)
            return
        }

        throw NSError(
            domain: "DesignOSAudioCaptureAgent",
            code: -1,
            userInfo: [NSLocalizedDescriptionKey: "system_audio_requires_macos_14_2"]
        )
    }

    public func stop() {
        if #available(macOS 14.2, *) {
            if aggregateDeviceId != 0 {
                if let ioProcId {
                    AudioDeviceStop(aggregateDeviceId, ioProcId)
                    AudioDeviceDestroyIOProcID(aggregateDeviceId, ioProcId)
                    self.ioProcId = nil
                }
                AudioHardwareDestroyAggregateDevice(aggregateDeviceId)
                aggregateDeviceId = 0
            }
            if tapId != 0 {
                AudioHardwareDestroyProcessTap(tapId)
                tapId = 0
            }
        }
    }

    private static func currentProcessObjectIds() throws -> [AudioObjectID] {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var pid = getpid()
        var processObjectId = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        try check(
            AudioObjectGetPropertyData(
                AudioObjectID(kAudioObjectSystemObject),
                &address,
                UInt32(MemoryLayout<pid_t>.size),
                &pid,
                &size,
                &processObjectId
            ),
            "system_audio_process_lookup_failed"
        )
        return processObjectId == kAudioObjectUnknown ? [] : [processObjectId]
    }
}
