#pragma once
#include <cstdint>

namespace rps {

enum EffectCode : int32_t {
    EFFECT_NONE = 0,
    EFFECT_ATTACK = 1,
    EFFECT_OVERLOADED = 2,
    EFFECT_ENERGY = 3,
    EFFECT_QUANTUM_P1 = 4,
    EFFECT_QUANTUM_P2 = 5,
    EFFECT_QUANTUM_CLASH = 6,
    EFFECT_DODGED = 7,
    EFFECT_SKILL_BURST = 8
};

struct CombatResult {
    int32_t isTie;
    int32_t p1Win;
    int32_t p2Win;
    int32_t p1ScoreDelta;
    int32_t p2ScoreDelta;
    int32_t p1HpDamage;
    int32_t p2HpDamage;
    int32_t roundBlocked;
    int32_t effectCode;
    int32_t dmgVal;
};

class CombatEngine {
public:
    void reset(uint32_t seed);
    CombatResult resolveRound(
        int32_t p1Move, int32_t p2Move,
        int32_t p1Action, int32_t p2Action,
        int32_t p1OverloadedRate, int32_t p1EnergyRate, int32_t p1QuantumRate,
        int32_t p2OverloadedRate, int32_t p2EnergyRate, int32_t p2QuantumRate,
        int32_t p1Combo, int32_t p2Combo,
        int32_t aiStance
    );

private:
    uint32_t rngState_ = 0x13579BDFu;
    float nextPercent();
};

}
