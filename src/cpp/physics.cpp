#include "physics.hpp"
#include "collision.hpp"
#include "math_utils.hpp"
#include <cmath>
#include <cstring>

namespace rps {

namespace {
constexpr float MIN_WORLD_DIM = 100.0f;
constexpr float MAX_WORLD_DIM = 16384.0f;
}

float PhysicsWorld::nextFloat() {
    return static_cast<float>(xorshift32(rngState_, 0xCAFEBABEu) & 0x00FFFFFFu) / 16777216.0f;
}

void PhysicsWorld::init(float width, float height, uint32_t seed) {
    width_ = (std::isfinite(width) && width >= MIN_WORLD_DIM && width <= MAX_WORLD_DIM) ? width : 960.0f;
    height_ = (std::isfinite(height) && height >= MIN_WORLD_DIM && height <= MAX_WORLD_DIM) ? height : 540.0f;
    rngState_ = seed ? seed : 0xCAFEBABEu;
    activeProjectiles_ = 0;
    collisionEvents_ = 0;
    std::memset(particles_, 0, sizeof(particles_));
    std::memset(projectiles_, 0, sizeof(projectiles_));

    units_[0] = width_ * 0.22f; units_[1] = height_ * 0.5f;
    units_[2] = 0.0f;           units_[3] = 0.0f;
    units_[4] = 24.0f;          units_[5] = 0.0f;

    units_[UNIT_STRIDE + 0] = width_ * 0.78f; units_[UNIT_STRIDE + 1] = height_ * 0.5f;
    units_[UNIT_STRIDE + 2] = 0.0f;           units_[UNIT_STRIDE + 3] = 0.0f;
    units_[UNIT_STRIDE + 4] = 24.0f;          units_[UNIT_STRIDE + 5] = 0.0f;

    unitTargets_[0] = units_[0]; unitTargets_[1] = units_[1];
    unitTargets_[2] = units_[UNIT_STRIDE + 0]; unitTargets_[3] = units_[UNIT_STRIDE + 1];

    initAmbientParticles();
}

void PhysicsWorld::initAmbientParticles() {
    activeParticles_ = 48;
    for (int32_t i = 0; i < activeParticles_; ++i) {
        float* p = &particles_[i * PARTICLE_STRIDE];
        p[0] = nextFloat() * width_;
        p[1] = nextFloat() * height_;
        p[2] = (nextFloat() - 0.5f) * 22.0f;
        p[3] = -nextFloat() * 30.0f - 8.0f;
        p[4] = -1.0f;
        p[5] = -1.0f;
        p[6] = nextFloat() * 2.0f + 0.9f;
        p[7] = (nextFloat() > 0.35f) ? 0.0f : 1.0f;
    }
}

void PhysicsWorld::resize(float width, float height) {
    if (!std::isfinite(width) || !std::isfinite(height) ||
        width < MIN_WORLD_DIM || height < MIN_WORLD_DIM ||
        width > MAX_WORLD_DIM || height > MAX_WORLD_DIM) {
        return;
    }
    float sx = width / width_;
    float sy = height / height_;
    width_ = width;
    height_ = height;
    for (int32_t i = 0; i < activeParticles_; ++i) {
        particles_[i * PARTICLE_STRIDE + 0] *= sx;
        particles_[i * PARTICLE_STRIDE + 1] *= sy;
    }
    for (int32_t i = 0; i < activeProjectiles_; ++i) {
        projectiles_[i * PROJECTILE_STRIDE + 0] *= sx;
        projectiles_[i * PROJECTILE_STRIDE + 1] *= sy;
    }
    for (int u = 0; u < 2; ++u) {
        float r = units_[u * UNIT_STRIDE + 4] > 0.0f ? units_[u * UNIT_STRIDE + 4] : 24.0f;
        units_[u * UNIT_STRIDE + 0] = clampf(units_[u * UNIT_STRIDE + 0] * sx, r, width_ - r);
        units_[u * UNIT_STRIDE + 1] = clampf(units_[u * UNIT_STRIDE + 1] * sy, r, height_ - r);
        unitTargets_[u * 2 + 0] = clampf(unitTargets_[u * 2 + 0] * sx, r, width_ - r);
        unitTargets_[u * 2 + 1] = clampf(unitTargets_[u * 2 + 1] * sy, r, height_ - r);
    }
}

void PhysicsWorld::spawnExplosion(float x, float y, int32_t count, int32_t colorType) {
    if (!std::isfinite(x) || !std::isfinite(y) || count <= 0) return;
    int32_t safeColor = clampi(colorType, 0, 1000);
    for (int32_t k = 0; k < count && activeParticles_ < MAX_PARTICLES; ++k) {
        float angle = nextFloat() * 6.2831853f;
        float speed = 60.0f + nextFloat() * 260.0f;
        float* p = &particles_[activeParticles_ * PARTICLE_STRIDE];
        p[0] = x;
        p[1] = y;
        p[2] = std::cos(angle) * speed;
        p[3] = std::sin(angle) * speed;
        p[4] = 0.45f + nextFloat() * 0.45f;
        p[5] = p[4];
        p[6] = 2.0f + nextFloat() * 3.5f;
        p[7] = static_cast<float>(safeColor);
        activeParticles_++;
    }
}

void PhysicsWorld::spawnProjectile(int32_t fromUnit, int32_t colorType) {
    if (fromUnit < 0 || fromUnit > 1 || activeProjectiles_ >= MAX_PROJECTILES) return;
    int32_t src = fromUnit;
    int32_t dst = 1 - src;
    int32_t safeColor = clampi(colorType, 0, 1000);
    float sx = units_[src * UNIT_STRIDE + 0];
    float sy = units_[src * UNIT_STRIDE + 1];
    float dx = units_[dst * UNIT_STRIDE + 0] - sx;
    float dy = units_[dst * UNIT_STRIDE + 1] - sy;
    if (!std::isfinite(sx) || !std::isfinite(sy) || !std::isfinite(dx) || !std::isfinite(dy)) return;
    float len = std::sqrt(dx * dx + dy * dy);
    float speed = 520.0f;
    float vx = (std::isfinite(len) && len > 1e-3f) ? (dx / len) * speed : (src == 0 ? speed : -speed);
    float vy = (std::isfinite(len) && len > 1e-3f) ? (dy / len) * speed : 0.0f;

    float* pr = &projectiles_[activeProjectiles_ * PROJECTILE_STRIDE];
    pr[0] = sx + (src == 0 ? 28.0f : -28.0f);
    pr[1] = sy;
    pr[2] = vx;
    pr[3] = vy;
    pr[4] = 9.0f;
    pr[5] = 1.6f;
    pr[6] = static_cast<float>(safeColor * 10 + src);
    activeProjectiles_++;
}

void PhysicsWorld::applyUnitImpulse(int32_t unitIdx, float ix, float iy) {
    if (unitIdx < 0 || unitIdx > 1 || !std::isfinite(ix) || !std::isfinite(iy)) return;
    units_[unitIdx * UNIT_STRIDE + 2] += ix;
    units_[unitIdx * UNIT_STRIDE + 3] += iy;
    units_[unitIdx * UNIT_STRIDE + 5] = 1.0f;
}

void PhysicsWorld::setUnitTarget(int32_t unitIdx, float tx, float ty) {
    if (unitIdx < 0 || unitIdx > 1 || !std::isfinite(tx) || !std::isfinite(ty)) return;
    float r = units_[unitIdx * UNIT_STRIDE + 4] > 0.0f ? units_[unitIdx * UNIT_STRIDE + 4] : 24.0f;
    float cx = clampf(tx, r, width_ - r);
    float cy = clampf(ty, r, height_ - r);
    unitTargets_[unitIdx * 2 + 0] = cx;
    unitTargets_[unitIdx * 2 + 1] = cy;

    float* unit = &units_[unitIdx * UNIT_STRIDE];
    float dx = cx - unit[0];
    float dy = cy - unit[1];
    if (dx * dx + dy * dy > 160.0f * 160.0f) {
        unit[0] = cx;
        unit[1] = cy;
        unit[2] = 0.0f;
        unit[3] = 0.0f;
    }
}

void PhysicsWorld::step(float dt, const PathfindingEngine& pathfinder) {
    if (!std::isfinite(dt)) return;
    float clampedDt = clampf(dt, 0.001f, 0.05f);
    collisionEvents_ = 0;

    const float particleDamp = std::pow(0.94f, clampedDt * 60.0f);
    const float unitDamp = std::pow(0.86f, clampedDt * 60.0f);

    int32_t i = 0;
    while (i < activeParticles_) {
        float* p = &particles_[i * PARTICLE_STRIDE];
        p[0] += p[2] * clampedDt;
        p[1] += p[3] * clampedDt;

        if (p[4] < 0.0f) {
            if (p[1] < -10.0f) { p[1] = height_ + 10.0f; p[0] = nextFloat() * width_; }
            if (p[0] < -10.0f) p[0] = width_ + 10.0f;
            if (p[0] > width_ + 10.0f) p[0] = -10.0f;
            ++i;
        } else {
            p[2] *= particleDamp;
            p[3] *= particleDamp;
            p[4] -= clampedDt;
            if (p[4] <= 0.0f) {
                activeParticles_--;
                if (i < activeParticles_) {
                    std::memcpy(p, &particles_[activeParticles_ * PARTICLE_STRIDE], sizeof(float) * PARTICLE_STRIDE);
                }
            } else {
                ++i;
            }
        }
    }

    float cellW = width_ / static_cast<float>(GRID_W);
    float cellH = height_ / static_cast<float>(GRID_H);
    for (int u = 0; u < 2; ++u) {
        float* unit = &units_[u * UNIT_STRIDE];
        float tx = unitTargets_[u * 2 + 0];
        float ty = unitTargets_[u * 2 + 1];
        float ax = (tx - unit[0]) * 6.5f;
        float ay = (ty - unit[1]) * 6.5f;
        unit[2] = (unit[2] + ax * clampedDt) * unitDamp;
        unit[3] = (unit[3] + ay * clampedDt) * unitDamp;
        unit[0] = clampf(unit[0] + unit[2] * clampedDt, unit[4], width_ - unit[4]);
        unit[1] = clampf(unit[1] + unit[3] * clampedDt, unit[4], height_ - unit[4]);
        if (unit[5] > 0.0f) unit[5] = clampf(unit[5] - clampedDt * 2.5f, 0.0f, 1.0f);

        CircleBody body{unit[0], unit[1], unit[4]};
        int32_t gx = static_cast<int32_t>(unit[0] / cellW);
        int32_t gy = static_cast<int32_t>(unit[1] / cellH);
        for (int32_t oy = gy - 1; oy <= gy + 1; ++oy) {
            for (int32_t ox = gx - 1; ox <= gx + 1; ++ox) {
                if (ox >= 0 && ox < GRID_W && oy >= 0 && oy < GRID_H && pathfinder.isBlocked(ox, oy)) {
                    AABB box{ox * cellW, oy * cellH, (ox + 1) * cellW, (oy + 1) * cellH};
                    float px = 0.0f, py = 0.0f;
                    if (CollisionSystem::checkCircleAABB(body, box, px, py)) {
                        unit[0] += px;
                        unit[1] += py;
                        body.x = unit[0];
                        body.y = unit[1];
                    }
                }
            }
        }
    }

    CircleBody pBody{units_[0], units_[1], units_[4]};
    CircleBody cBody{units_[UNIT_STRIDE], units_[UNIT_STRIDE + 1], units_[UNIT_STRIDE + 4]};
    float overlap = 0.0f, nx = 0.0f, ny = 0.0f;
    if (CollisionSystem::checkCircleCircle(pBody, cBody, overlap, nx, ny)) {
        units_[0] -= nx * overlap * 0.5f;
        units_[1] -= ny * overlap * 0.5f;
        units_[UNIT_STRIDE] += nx * overlap * 0.5f;
        units_[UNIT_STRIDE + 1] += ny * overlap * 0.5f;
        collisionEvents_++;
    }

    for (int u = 0; u < 2; ++u) {
        float* unit = &units_[u * UNIT_STRIDE];
        unit[0] = clampf(unit[0], unit[4], width_ - unit[4]);
        unit[1] = clampf(unit[1], unit[4], height_ - unit[4]);
    }

    int32_t j = 0;
    while (j < activeProjectiles_) {
        float* pr = &projectiles_[j * PROJECTILE_STRIDE];
        pr[0] += pr[2] * clampedDt;
        pr[1] += pr[3] * clampedDt;
        pr[5] -= clampedDt;

        int32_t encoded = std::isfinite(pr[6]) ? static_cast<int32_t>(pr[6]) : 0;
        int32_t src = (encoded % 10 == 0) ? 0 : 1;
        int32_t colorType = encoded / 10;

        if (activeParticles_ < MAX_PARTICLES && nextFloat() < 0.65f) {
            float* tp = &particles_[activeParticles_ * PARTICLE_STRIDE];
            tp[0] = pr[0];
            tp[1] = pr[1];
            tp[2] = -pr[2] * 0.08f + (nextFloat() - 0.5f) * 20.0f;
            tp[3] = -pr[3] * 0.08f + (nextFloat() - 0.5f) * 20.0f;
            tp[4] = 0.22f;
            tp[5] = 0.22f;
            tp[6] = 2.4f;
            tp[7] = static_cast<float>(colorType);
            activeParticles_++;
        }

        int32_t dst = 1 - src;
        CircleBody projBody{pr[0], pr[1], pr[4]};
        CircleBody targetBody{units_[dst * UNIT_STRIDE], units_[dst * UNIT_STRIDE + 1], units_[dst * UNIT_STRIDE + 4]};
        bool hit = CollisionSystem::checkCircleCircle(projBody, targetBody, overlap, nx, ny);

        if (hit) {
            collisionEvents_++;
            spawnExplosion(pr[0], pr[1], 18, colorType);
            applyUnitImpulse(dst, pr[2] * 0.35f, pr[3] * 0.2f);
        }

        bool outOfBounds = pr[0] < -20.0f || pr[0] > width_ + 20.0f || pr[1] < -20.0f || pr[1] > height_ + 20.0f;
        if (hit || outOfBounds || pr[5] <= 0.0f) {
            activeProjectiles_--;
            if (j < activeProjectiles_) {
                std::memcpy(pr, &projectiles_[activeProjectiles_ * PROJECTILE_STRIDE], sizeof(float) * PROJECTILE_STRIDE);
            }
        } else {
            ++j;
        }
    }
}

}
