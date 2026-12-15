#include "collision.hpp"
#include "math_utils.hpp"
#include <cmath>

namespace rps {

bool CollisionSystem::checkCircleCircle(const CircleBody& a, const CircleBody& b, float& outOverlap, float& outNx, float& outNy) {
    if (!std::isfinite(a.x) || !std::isfinite(a.y) || !std::isfinite(a.r) ||
        !std::isfinite(b.x) || !std::isfinite(b.y) || !std::isfinite(b.r) ||
        a.r <= 0.0f || b.r <= 0.0f) {
        outOverlap = 0.0f;
        outNx = 0.0f;
        outNy = 0.0f;
        return false;
    }

    float dx = b.x - a.x;
    float dy = b.y - a.y;
    float rSum = a.r + b.r;
    float distSq = dx * dx + dy * dy;
    if (!std::isfinite(distSq) || distSq >= rSum * rSum) {
        outOverlap = 0.0f;
        outNx = 0.0f;
        outNy = 0.0f;
        return false;
    }
    float dist = std::sqrt(distSq);
    if (dist > 1e-5f) {
        outNx = dx / dist;
        outNy = dy / dist;
        outOverlap = rSum - dist;
    } else {
        outNx = 1.0f;
        outNy = 0.0f;
        outOverlap = rSum;
    }
    return true;
}

bool CollisionSystem::checkCircleAABB(const CircleBody& c, const AABB& box, float& outPushX, float& outPushY) {
    if (!std::isfinite(c.x) || !std::isfinite(c.y) || !std::isfinite(c.r) ||
        !std::isfinite(box.minX) || !std::isfinite(box.minY) ||
        !std::isfinite(box.maxX) || !std::isfinite(box.maxY) ||
        c.r <= 0.0f || box.minX > box.maxX || box.minY > box.maxY) {
        outPushX = 0.0f;
        outPushY = 0.0f;
        return false;
    }

    float closestX = clampf(c.x, box.minX, box.maxX);
    float closestY = clampf(c.y, box.minY, box.maxY);
    float dx = c.x - closestX;
    float dy = c.y - closestY;
    float distSq = dx * dx + dy * dy;
    if (!std::isfinite(distSq) || distSq >= c.r * c.r) {
        outPushX = 0.0f;
        outPushY = 0.0f;
        return false;
    }
    float dist = std::sqrt(distSq);
    if (dist > 1e-5f) {
        float overlap = c.r - dist;
        outPushX = (dx / dist) * overlap;
        outPushY = (dy / dist) * overlap;
    } else {
        float left = c.x - box.minX;
        float right = box.maxX - c.x;
        float top = c.y - box.minY;
        float bottom = box.maxY - c.y;
        float minDist = left;
        outPushX = -(left + c.r);
        outPushY = 0.0f;
        if (right < minDist) {
            minDist = right;
            outPushX = right + c.r;
            outPushY = 0.0f;
        }
        if (top < minDist) {
            minDist = top;
            outPushX = 0.0f;
            outPushY = -(top + c.r);
        }
        if (bottom < minDist) {
            outPushX = 0.0f;
            outPushY = bottom + c.r;
        }
    }
    return true;
}

bool CollisionSystem::checkPointInCircle(float px, float py, const CircleBody& c) {
    if (!std::isfinite(px) || !std::isfinite(py) ||
        !std::isfinite(c.x) || !std::isfinite(c.y) || !std::isfinite(c.r) ||
        c.r <= 0.0f) {
        return false;
    }
    float dx = px - c.x;
    float dy = py - c.y;
    float distSq = dx * dx + dy * dy;
    return std::isfinite(distSq) && distSq <= (c.r * c.r);
}

}
