#pragma once
#include <cmath>
#include <cstdint>

namespace rps {

inline uint32_t xorshift32(uint32_t& state, uint32_t fallbackSeed = 0x12345678u) {
    uint32_t x = state ? state : fallbackSeed;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    state = x;
    return x;
}

inline float clampf(float v, float lo, float hi) {
    if (!std::isfinite(v)) return lo;
    return v < lo ? lo : (v > hi ? hi : v);
}

inline int32_t clampi(int32_t v, int32_t lo, int32_t hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

inline int32_t iabs_safe(int32_t v) {
    if (v >= 0) return v;
    int64_t wide = -static_cast<int64_t>(v);
    return wide > 2147483647LL ? 2147483647 : static_cast<int32_t>(wide);
}

}
