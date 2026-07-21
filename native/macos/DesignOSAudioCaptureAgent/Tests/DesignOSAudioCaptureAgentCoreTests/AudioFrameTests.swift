@testable import DesignOSAudioCaptureAgentCore
import Foundation
import XCTest

final class AudioFrameTests: XCTestCase {
    func testEncodedFrameUsesLengthPrefixedBackendBodyFormat() {
        let frame = AudioFrame(
            source: .system,
            timestampMs: 0x0102_0304_0506_0708,
            pcm16: Data([0xaa, 0xbb, 0xcc])
        )

        let encoded = frame.encoded()

        XCTAssertEqual(encoded.count, 16)
        XCTAssertEqual(Array(encoded.prefix(4)), [0, 0, 0, 12])
        XCTAssertEqual(encoded[4], AudioSource.system.rawValue)
        XCTAssertEqual(Array(encoded[5..<13]), [1, 2, 3, 4, 5, 6, 7, 8])
        XCTAssertEqual(Array(encoded[13..<16]), [0xaa, 0xbb, 0xcc])
    }
}
