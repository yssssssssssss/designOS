@testable import DesignOSAudioCaptureAgentCore
import CoreAudio
import XCTest

final class SystemAudioTapTests: XCTestCase {
    func testAggregateDeviceDescriptionContainsPrivateTapComposition() throws {
        let description = AggregateDeviceDescription(
            uid: "designos.aggregate",
            name: "DesignOS Aggregate",
            tapUID: "tap-uid"
        ).dictionary()

        XCTAssertEqual(description[kAudioAggregateDeviceUIDKey] as? String, "designos.aggregate")
        XCTAssertEqual(description[kAudioAggregateDeviceNameKey] as? String, "DesignOS Aggregate")
        XCTAssertEqual(description[kAudioAggregateDeviceIsPrivateKey] as? Bool, true)
        XCTAssertEqual(description[kAudioAggregateDeviceTapAutoStartKey] as? Bool, false)

        let taps = try XCTUnwrap(description[kAudioAggregateDeviceTapListKey] as? [[String: Any]])
        XCTAssertEqual(taps.count, 1)
        XCTAssertEqual(taps[0][kAudioSubTapUIDKey] as? String, "tap-uid")
        XCTAssertEqual(taps[0][kAudioSubTapDriftCompensationKey] as? Bool, true)
    }
}
