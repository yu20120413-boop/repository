#include "combat.hpp"
#include "math_utils.hpp"

namespace rps {

namespace {
constexpr int32_t ACTION_DEFEND = 1;
constexpr int32_t ACTION_DODGE = 2;
constexpr int32_t ACTION_SKILL = 3;

constexpr float DODGE_SUCCESS_RATE = 55.0f;

template <typename RollFn>
void resolveOneSidedWin(
    int32_t atkAction,
    int32_t defAction,
    int32_t atkOverloadedRate,
    int32_t defEnergyRate,
    int32_t atkCombo,
    RollFn&& nextPercent,
    int32_t& outScoreDelta,
    int32_t& outDefHpDamage,
    int32_t& outRoundBlocked,
    int32_t& outEffectCode,
    int32_t& outDmgVal
) {
    if (defAction == ACTION_DODGE && nextPercent() < DODGE_SUCCESS_RATE) {
        outRoundBlocked = 1;
        outEffectCode = EFFECT_DODGED;
        return;
    }

    bool isOverloaded = (atkAction != ACTION_DEFEND) && (nextPercent() < static_cast<float>(atkOverloadedRate));
    bool isEnergy = nextPercent() < static_cast<float>(defEnergyRate);
    int32_t skillBonus = (atkAction == ACTION_SKILL) ? 1 : 0;
    int32_t finalDmg = (isOverloaded ? 2 : 1) + skillBonus - (isEnergy ? 1 : 0);

    if (finalDmg > 0) {
        outScoreDelta = finalDmg;
        outDmgVal = finalDmg;
        int32_t hpDmg = finalDmg * 15 + (atkCombo * 3);
        if (atkAction == ACTION_DEFEND) hpDmg = (hpDmg * 70) / 100;
        else if (atkAction == ACTION_DODGE) hpDmg = (hpDmg * 80) / 100;
        if (defAction == ACTION_DEFEND) hpDmg = (hpDmg * 65) / 100;
        outDefHpDamage = hpDmg;
        outEffectCode = isOverloaded ? EFFECT_OVERLOADED : (skillBonus > 0 ? EFFECT_SKILL_BURST : EFFECT_ATTACK);
    } else {
        outRoundBlocked = 1;
        outEffectCode = EFFECT_ENERGY;
    }
}
}

void CombatEngine::reset(uint32_t seed) {
    rngState_ = seed ? seed : 0x13579BDFu;
}

float CombatEngine::nextPercent() {
    return (static_cast<float>(xorshift32(rngState_, 0x13579BDFu) & 0x00FFFFFFu) / 16777216.0f) * 100.0f;
}

CombatResult CombatEngine::resolveRound(
    int32_t p1Move, int32_t p2Move,
    int32_t p1Action, int32_t p2Action,
    int32_t p1OverloadedRate, int32_t p1EnergyRate, int32_t p1QuantumRate,
    int32_t p2OverloadedRate, int32_t p2EnergyRate, int32_t p2QuantumRate,
    int32_t p1Combo, int32_t p2Combo,
    int32_t aiStance
) {
    CombatResult r{};

    if (p1Move < 0 || p1Move > 2 || p2Move < 0 || p2Move > 2) {
        r.isTie = 1;
        r.effectCode = EFFECT_NONE;
        return r;
    }
    p1Action = clampi(p1Action, 0, 4);
    p2Action = clampi(p2Action, 0, 4);
    aiStance = clampi(aiStance, 0, 3);

    p1OverloadedRate = clampi(p1OverloadedRate, 0, 100);
    p1EnergyRate = clampi(p1EnergyRate, 0, 100);
    p1QuantumRate = clampi(p1QuantumRate, 0, 100);
    p2OverloadedRate = clampi(p2OverloadedRate, 0, 100);
    p2EnergyRate = clampi(p2EnergyRate, 0, 100);
    p2QuantumRate = clampi(p2QuantumRate, 0, 100);

    r.isTie = (p1Move == p2Move) ? 1 : 0;
    r.p1Win = ((p1Move == 0 && p2Move == 2) || (p1Move == 1 && p2Move == 0) || (p1Move == 2 && p2Move == 1)) ? 1 : 0;
    r.p2Win = (!r.isTie && !r.p1Win) ? 1 : 0;

    int32_t effP2Overloaded = p2OverloadedRate + (aiStance == 1 ? 12 : 0);
    int32_t effP2Energy = p2EnergyRate + (aiStance == 2 ? 12 : 0);
    int32_t effP2Quantum = p2QuantumRate + (aiStance == 3 ? 12 : 0);

    int32_t effP1Overloaded = clampi(p1OverloadedRate + (p1Action == ACTION_SKILL ? 30 : 0), 0, 100);
    int32_t effP1Energy = clampi(p1EnergyRate + (p1Action == ACTION_DEFEND ? 25 : 0), 0, 100);
    int32_t effP1Quantum = clampi(p1QuantumRate + (p1Action == ACTION_SKILL ? 25 : 0), 0, 100);

    if (p2Action == ACTION_DEFEND) effP2Energy += 25;
    if (p2Action == ACTION_SKILL) {
        effP2Overloaded += 30;
        effP2Quantum += 25;
    }
    effP2Overloaded = clampi(effP2Overloaded, 0, 100);
    effP2Energy = clampi(effP2Energy, 0, 100);
    effP2Quantum = clampi(effP2Quantum, 0, 100);

    int32_t safeP1Combo = clampi(p1Combo, 0, 50);
    int32_t safeP2Combo = clampi(p2Combo, 0, 50);

    auto roll = [this]() { return nextPercent(); };

    if (r.isTie) {
        bool p1Quantum = nextPercent() < static_cast<float>(effP1Quantum);
        bool p2Quantum = nextPercent() < static_cast<float>(effP2Quantum);
        if (p1Quantum && !p2Quantum) {
            r.p1ScoreDelta = 1;
            r.p2HpDamage = 14 + (safeP1Combo * 2);
            r.effectCode = EFFECT_QUANTUM_P1;
            r.dmgVal = 1;
        } else if (p2Quantum && !p1Quantum) {
            r.p2ScoreDelta = 1;
            r.p1HpDamage = 14 + (safeP2Combo * 2);
            r.effectCode = EFFECT_QUANTUM_P2;
            r.dmgVal = 1;
        } else if (p1Quantum && p2Quantum) {
            r.effectCode = EFFECT_QUANTUM_CLASH;
        } else {
            r.effectCode = EFFECT_NONE;
        }
    } else if (r.p1Win) {
        resolveOneSidedWin(
            p1Action, p2Action, effP1Overloaded, effP2Energy, safeP1Combo, roll,
            r.p1ScoreDelta, r.p2HpDamage, r.roundBlocked, r.effectCode, r.dmgVal
        );
    } else {
        resolveOneSidedWin(
            p2Action, p1Action, effP2Overloaded, effP1Energy, safeP2Combo, roll,
            r.p2ScoreDelta, r.p1HpDamage, r.roundBlocked, r.effectCode, r.dmgVal
        );
    }

    return r;
}

}
