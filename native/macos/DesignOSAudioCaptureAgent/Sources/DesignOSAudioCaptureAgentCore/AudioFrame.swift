import Foundation

enum AudioSource: UInt8 {
    case microphone = 1
    case system = 2
}

struct AudioFrame {
    let source: AudioSource
    let timestampMs: UInt64
    let pcm16: Data

    func encoded() -> Data {
        var body = Data()
        body.append(source.rawValue)
        body.appendUInt64BE(timestampMs)
        body.append(pcm16)

        var output = Data()
        output.appendUInt32BE(UInt32(body.count))
        output.append(body)
        return output
    }
}

extension Data {
    mutating func appendUInt32BE(_ value: UInt32) {
        append(UInt8((value >> 24) & 0xff))
        append(UInt8((value >> 16) & 0xff))
        append(UInt8((value >> 8) & 0xff))
        append(UInt8(value & 0xff))
    }

    mutating func appendUInt64BE(_ value: UInt64) {
        append(UInt8((value >> 56) & 0xff))
        append(UInt8((value >> 48) & 0xff))
        append(UInt8((value >> 40) & 0xff))
        append(UInt8((value >> 32) & 0xff))
        append(UInt8((value >> 24) & 0xff))
        append(UInt8((value >> 16) & 0xff))
        append(UInt8((value >> 8) & 0xff))
        append(UInt8(value & 0xff))
    }
}
