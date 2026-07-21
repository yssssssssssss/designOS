import Foundation

public final class FrameWriter {
    private let output = FileHandle.standardOutput
    private let lock = NSLock()

    public init() {}

    func write(_ frame: AudioFrame) {
        lock.lock()
        defer { lock.unlock() }
        output.write(frame.encoded())
    }
}
