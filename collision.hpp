#pragma once
#include <cstdint>

namespace rps {

struct CircleBody {
    float x;
    float y;
    float r;
};

struct AABB {
    float minX;
    float minY;
    float maxX;
    float maxY;
};

class CollisionSystem {
public:
    static bool checkCircleCircle(const CircleBody& a, const CircleBody& b, float& outOverlap, float& outNx, float& outNy);
    static bool checkCircleAABB(const CircleBody& c, const AABB& box, float& outPushX, float& outPushY);
    static bool checkPointInCircle(float px, float py, const CircleBody& c);
};

}
