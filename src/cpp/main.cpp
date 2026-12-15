#include <cmath>
#include <cstdint>
#include <emscripten/emscripten.h>
#include "ai_engine.hpp"
#include "pathfinding.hpp"
#include "physics.hpp"
#include "combat.hpp"

using namespace rps;

namespace {
StandardAI gStandardAI;
NeuralTacticalAI gNeuralAI;
PathfindingEngine gPathfinder;
PhysicsWorld gPhysics;
CombatEngine gCombat;
bool gInitialized = false;

int32_t gDecisionIntBuf[4]{};
float gDecisionProbBuf[8]{};
int32_t gCombatResultBuf[10]{};

inline float sanitizeFloat(float v, float fallback) {
    return std::isfinite(v) ? v : fallback;
}

inline void ensureInitialized() {
    if (gInitialized) return;
    gStandardAI.reset(0x1111u);
    gNeuralAI.reset(0x2222u);
    gPathfinder.initDefaultMap();
    gPhysics.init(960.0f, 540.0f, 0x3333u);
    gCombat.reset(0x4444u);
    gInitialized = true;
}
}

extern "C" {

EMSCRIPTEN_KEEPALIVE
void engine_init(float canvasW, float canvasH, uint32_t seed) {
    gStandardAI.reset(seed ^ 0x1111u);
    gNeuralAI.reset(seed ^ 0x2222u);
    gPathfinder.initDefaultMap();
    gPhysics.init(sanitizeFloat(canvasW, 960.0f), sanitizeFloat(canvasH, 540.0f), seed ^ 0x3333u);
    gCombat.reset(seed ^ 0x4444u);
    gInitialized = true;
}

EMSCRIPTEN_KEEPALIVE
void engine_reset_battle(uint32_t seed) {
    ensureInitialized();
    gStandardAI.reset(seed ^ 0x5555u);
    gNeuralAI.reset(seed ^ 0x6666u);
    gCombat.reset(seed ^ 0x7777u);
}

EMSCRIPTEN_KEEPALIVE
const int32_t* ai_decide(
    int32_t aiTier,
    int32_t lastMove0, int32_t lastMove1, int32_t lastMove2,
    float attackFreq, float defenseFreq,
    float hpGap, float playerCombo, float aiCombo,
    float battleRhythm, float roundProgress, float aiEnergy,
    int32_t currentStance
) {
    ensureInitialized();
    AIInputFeatures feat{};
    feat.lastMoves[0] = lastMove0;
    feat.lastMoves[1] = lastMove1;
    feat.lastMoves[2] = lastMove2;
    feat.attackFreq = sanitizeFloat(attackFreq, 0.5f);
    feat.defenseFreq = sanitizeFloat(defenseFreq, 0.2f);
    feat.hpGap = sanitizeFloat(hpGap, 0.0f);
    feat.playerCombo = sanitizeFloat(playerCombo, 0.0f);
    feat.aiCombo = sanitizeFloat(aiCombo, 0.0f);
    feat.battleRhythm = sanitizeFloat(battleRhythm, 0.5f);
    feat.roundProgress = sanitizeFloat(roundProgress, 0.0f);
    feat.aiEnergy = sanitizeFloat(aiEnergy, 0.0f);
    feat.currentStance = currentStance;

    AIDecision d = (aiTier == 1) ? gNeuralAI.decide(feat) : gStandardAI.decide(feat);
    float safeConf = sanitizeFloat(d.confidence, 0.0f);
    if (safeConf < 0.0f) safeConf = 0.0f;
    if (safeConf > 1.0f) safeConf = 1.0f;

    gDecisionIntBuf[0] = d.move;
    gDecisionIntBuf[1] = d.action;
    gDecisionIntBuf[2] = d.stance;
    gDecisionIntBuf[3] = static_cast<int32_t>(safeConf * 1000.0f);

    for (int i = 0; i < 3; ++i) gDecisionProbBuf[i] = sanitizeFloat(d.moveProbs[i], 0.0f);
    for (int i = 0; i < 5; ++i) gDecisionProbBuf[3 + i] = sanitizeFloat(d.actionProbs[i], 0.0f);
    return gDecisionIntBuf;
}

EMSCRIPTEN_KEEPALIVE
const float* ai_get_last_probs() {
    ensureInitialized();
    return gDecisionProbBuf;
}

EMSCRIPTEN_KEEPALIVE
void ai_feedback(int32_t aiTier, int32_t playerMove, int32_t playerAction, float aiReward) {
    ensureInitialized();
    gStandardAI.recordPlayerMove(playerMove);

    if (aiTier == 1 && std::isfinite(aiReward)) {
        gNeuralAI.learnFromOutcome(playerMove, playerAction, aiReward);
    }
}

EMSCRIPTEN_KEEPALIVE
const int32_t* combat_resolve_round(
    int32_t p1Move, int32_t p2Move,
    int32_t p1Action, int32_t p2Action,
    int32_t p1Overloaded, int32_t p1Energy, int32_t p1Quantum,
    int32_t p2Overloaded, int32_t p2Energy, int32_t p2Quantum,
    int32_t p1Combo, int32_t p2Combo,
    int32_t aiStance
) {
    ensureInitialized();
    CombatResult res = gCombat.resolveRound(
        p1Move, p2Move, p1Action, p2Action,
        p1Overloaded, p1Energy, p1Quantum,
        p2Overloaded, p2Energy, p2Quantum,
        p1Combo, p2Combo, aiStance
    );
    gCombatResultBuf[0] = res.isTie;
    gCombatResultBuf[1] = res.p1Win;
    gCombatResultBuf[2] = res.p2Win;
    gCombatResultBuf[3] = res.p1ScoreDelta;
    gCombatResultBuf[4] = res.p2ScoreDelta;
    gCombatResultBuf[5] = res.p1HpDamage;
    gCombatResultBuf[6] = res.p2HpDamage;
    gCombatResultBuf[7] = res.roundBlocked;
    gCombatResultBuf[8] = res.effectCode;
    gCombatResultBuf[9] = res.dmgVal;
    return gCombatResultBuf;
}

EMSCRIPTEN_KEEPALIVE
void map_set_cell(int32_t x, int32_t y, int32_t blocked) {
    ensureInitialized();
    gPathfinder.setCell(x, y, blocked ? 1 : 0);
}

EMSCRIPTEN_KEEPALIVE
void map_reset_default() {
    ensureInitialized();
    gPathfinder.initDefaultMap();
}

EMSCRIPTEN_KEEPALIVE
int32_t path_find(int32_t sx, int32_t sy, int32_t gx, int32_t gy) {
    ensureInitialized();
    return gPathfinder.findPath(sx, sy, gx, gy);
}

EMSCRIPTEN_KEEPALIVE
const int32_t* path_get_buffer() {
    ensureInitialized();
    return gPathfinder.getPathBuffer();
}

EMSCRIPTEN_KEEPALIVE
void physics_resize(float w, float h) {
    ensureInitialized();
    if (!std::isfinite(w) || !std::isfinite(h)) return;
    gPhysics.resize(w, h);
}

EMSCRIPTEN_KEEPALIVE
void physics_step(float dt) {
    ensureInitialized();
    if (!std::isfinite(dt)) return;
    gPhysics.step(dt, gPathfinder);
}

EMSCRIPTEN_KEEPALIVE
void physics_spawn_explosion(float x, float y, int32_t count, int32_t colorType) {
    ensureInitialized();
    if (!std::isfinite(x) || !std::isfinite(y)) return;
    gPhysics.spawnExplosion(x, y, count, colorType);
}

EMSCRIPTEN_KEEPALIVE
void physics_spawn_projectile(int32_t fromUnit, int32_t colorType) {
    ensureInitialized();
    gPhysics.spawnProjectile(fromUnit, colorType);
}

EMSCRIPTEN_KEEPALIVE
void physics_set_unit_target(int32_t unitIdx, float tx, float ty) {
    ensureInitialized();
    if (!std::isfinite(tx) || !std::isfinite(ty)) return;
    gPhysics.setUnitTarget(unitIdx, tx, ty);
}

EMSCRIPTEN_KEEPALIVE
const float* physics_get_particles() {
    ensureInitialized();
    return gPhysics.getParticleBuffer();
}

EMSCRIPTEN_KEEPALIVE
int32_t physics_get_particle_count() {
    ensureInitialized();
    return gPhysics.getParticleCount();
}

EMSCRIPTEN_KEEPALIVE
int32_t physics_get_max_particles() { return rps::MAX_PARTICLES; }

EMSCRIPTEN_KEEPALIVE
const float* physics_get_projectiles() {
    ensureInitialized();
    return gPhysics.getProjectileBuffer();
}

EMSCRIPTEN_KEEPALIVE
int32_t physics_get_projectile_count() {
    ensureInitialized();
    return gPhysics.getProjectileCount();
}

EMSCRIPTEN_KEEPALIVE
const float* physics_get_units() {
    ensureInitialized();
    return gPhysics.getUnitBuffer();
}

EMSCRIPTEN_KEEPALIVE
int32_t physics_get_collision_events() {
    ensureInitialized();
    return gPhysics.getCollisionEvents();
}

}
