#pragma once
#include <cstdint>
#include "pathfinding.hpp"

namespace rps {

constexpr int MAX_PARTICLES = 256;
constexpr int PARTICLE_STRIDE = 8;
constexpr int MAX_PROJECTILES = 32;
constexpr int PROJECTILE_STRIDE = 7;
constexpr int UNIT_STRIDE = 6;

class PhysicsWorld {
public:
    void init(float width, float height, uint32_t seed);
    void resize(float width, float height);
    void step(float dt, const PathfindingEngine& pathfinder);
    void spawnExplosion(float x, float y, int32_t count, int32_t colorType);
    void spawnProjectile(int32_t fromUnit, int32_t colorType);
    void applyUnitImpulse(int32_t unitIdx, float ix, float iy);
    void setUnitTarget(int32_t unitIdx, float tx, float ty);

    const float* getParticleBuffer() const { return particles_; }
    int32_t getParticleCount() const { return activeParticles_; }
    const float* getProjectileBuffer() const { return projectiles_; }
    int32_t getProjectileCount() const { return activeProjectiles_; }
    const float* getUnitBuffer() const { return units_; }
    int32_t getCollisionEvents() const { return collisionEvents_; }

private:
    float width_ = 960.0f;
    float height_ = 540.0f;
    uint32_t rngState_ = 0xCAFEBABEu;
    float particles_[MAX_PARTICLES * PARTICLE_STRIDE]{};
    int32_t activeParticles_ = 0;
    float projectiles_[MAX_PROJECTILES * PROJECTILE_STRIDE]{};
    int32_t activeProjectiles_ = 0;
    float units_[2 * UNIT_STRIDE]{};
    float unitTargets_[4]{};
    int32_t collisionEvents_ = 0;

    float nextFloat();
    void initAmbientParticles();
};

}
