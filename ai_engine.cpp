#include "ai_engine.hpp"
#include "math_utils.hpp"
#include <cmath>
#include <cstring>

namespace rps {

namespace {
inline int32_t counterOf(int32_t move) {
    return (move + 1) % AI_NUM_MOVES;
}

void softmax(const float* logits, float* probs, int32_t n, float temp) {
    float maxVal = logits[0];
    for (int32_t i = 1; i < n; ++i) {
        if (logits[i] > maxVal) maxVal = logits[i];
    }
    float invT = 1.0f / (temp > 0.1f ? temp : 0.1f);
    float sum = 0.0f;
    for (int32_t i = 0; i < n; ++i) {
        probs[i] = std::exp((logits[i] - maxVal) * invT);
        sum += probs[i];
    }
    float invSum = sum > 1e-8f ? (1.0f / sum) : (1.0f / static_cast<float>(n));
    for (int32_t i = 0; i < n; ++i) {
        probs[i] *= invSum;
    }
}
}

void StandardAI::reset(uint32_t seed) {
    historyHead_ = 0;
    historyCount_ = 0;
    std::memset(history_, 0, sizeof(history_));
    std::memset(transitions_, 0, sizeof(transitions_));
    rngState_ = seed ? seed : 0x9E3779B9u;
}

float StandardAI::nextFloat() {
    return static_cast<float>(xorshift32(rngState_, 0x12345678u) & 0x00FFFFFFu) / 16777216.0f;
}

void StandardAI::recordPlayerMove(int32_t move) {
    if (move < 0 || move >= AI_NUM_MOVES) return;
    if (historyCount_ > 0) {
        int32_t prevIdx = (historyHead_ + AI_HISTORY_CAP - 1) % AI_HISTORY_CAP;
        int32_t prev = history_[prevIdx];
        if (transitions_[prev][move] >= 1000000) {
            for (int i = 0; i < AI_NUM_MOVES; ++i) {
                for (int j = 0; j < AI_NUM_MOVES; ++j) {
                    transitions_[i][j] >>= 1;
                }
            }
        }
        transitions_[prev][move]++;
    }
    history_[historyHead_] = move;
    historyHead_ = (historyHead_ + 1) % AI_HISTORY_CAP;
    if (historyCount_ < AI_HISTORY_CAP) {
        historyCount_++;
    }
}

AIDecision StandardAI::decide(const AIInputFeatures& feat) {
    AIDecision out{};
    out.stance = clampi(feat.currentStance, 0, 3);

    float scores[AI_NUM_MOVES] = {
        1.0f + nextFloat() * 0.25f,
        1.0f + nextFloat() * 0.25f,
        1.0f + nextFloat() * 0.25f
    };
    int32_t window = historyCount_ < 5 ? historyCount_ : 5;
    for (int32_t i = 0; i < window; ++i) {
        int32_t idx = (historyHead_ + AI_HISTORY_CAP - 1 - i) % AI_HISTORY_CAP;
        int32_t m = history_[idx];
        if (m >= 0 && m < AI_NUM_MOVES) {
            scores[m] += 1.0f + (0.15f * static_cast<float>(window - i));
        }
    }
    if (historyCount_ > 0) {
        int32_t lastIdx = (historyHead_ + AI_HISTORY_CAP - 1) % AI_HISTORY_CAP;
        int32_t last = history_[lastIdx];
        if (last >= 0 && last < AI_NUM_MOVES) {
            for (int32_t m = 0; m < AI_NUM_MOVES; ++m) {
                scores[m] += static_cast<float>(transitions_[last][m]) * 0.6f;
            }
        }
    }

    int32_t predictedPlayer = 0;
    float maxScore = scores[0];
    float totalScore = scores[0];
    for (int32_t m = 1; m < AI_NUM_MOVES; ++m) {
        totalScore += scores[m];
        if (scores[m] > maxScore) {
            maxScore = scores[m];
            predictedPlayer = m;
        }
    }

    out.move = counterOf(predictedPlayer);
    out.confidence = clampf(maxScore / (totalScore > 1e-5f ? totalScore : 1.0f), 0.34f, 0.92f);

    for (int32_t m = 0; m < AI_NUM_MOVES; ++m) {
        int32_t counterIdx = counterOf(m);
        out.moveProbs[counterIdx] = scores[m] / (totalScore > 1e-5f ? totalScore : 3.0f);
    }

    out.action = 0;
    for (int32_t a = 0; a < AI_NUM_ACTIONS; ++a) {
        out.actionProbs[a] = (a == 0) ? 1.0f : 0.0f;
    }
    return out;
}

void NeuralTacticalAI::reset(uint32_t seed) {
    rngState_ = seed ? seed : 0xA5A5F00Du;
    currentStance_ = 0;
    baselineReward_ = 0.0f;
    temperature_ = 0.85f;
    totalRounds_ = 0;
    std::memset(moveCounts_, 0, sizeof(moveCounts_));
    std::memset(lastInput_, 0, sizeof(lastInput_));
    std::memset(lastH1_, 0, sizeof(lastH1_));
    std::memset(lastH2_, 0, sizeof(lastH2_));
    for (int i = 0; i < AI_NUM_MOVES; ++i) lastMoveProbs_[i] = 1.0f / static_cast<float>(AI_NUM_MOVES);
    for (int i = 0; i < AI_NUM_ACTIONS; ++i) lastActProbs_[i] = (i == 0) ? 1.0f : 0.0f;
    lastChosenMove_ = 0;
    lastChosenAction_ = 0;
    initWeights();
}

float NeuralTacticalAI::nextFloat() {
    return static_cast<float>(xorshift32(rngState_, 0x12345678u) & 0x00FFFFFFu) / 16777216.0f;
}

void NeuralTacticalAI::initWeights() {
    auto randSigned = [this](float scale) {
        return (nextFloat() * 2.0f - 1.0f) * scale;
    };

    float s1 = std::sqrt(2.0f / static_cast<float>(AI_INPUT_DIM));
    for (int i = 0; i < AI_HIDDEN1_DIM; ++i) {
        b1_[i] = randSigned(0.08f);
        for (int j = 0; j < AI_INPUT_DIM; ++j) {
            w1_[i][j] = randSigned(s1);
        }
    }

    float s2 = std::sqrt(2.0f / static_cast<float>(AI_HIDDEN1_DIM));
    for (int i = 0; i < AI_HIDDEN2_DIM; ++i) {
        b2_[i] = randSigned(0.06f);
        for (int j = 0; j < AI_HIDDEN1_DIM; ++j) {
            w2_[i][j] = randSigned(s2);
        }
    }

    float s3 = std::sqrt(1.0f / static_cast<float>(AI_HIDDEN2_DIM));
    for (int i = 0; i < AI_NUM_MOVES; ++i) {
        bMove_[i] = randSigned(0.05f);
        for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
            wMove_[i][j] = randSigned(s3);
        }
    }

    const float actBiasInit[AI_NUM_ACTIONS] = {0.45f, 0.05f, 0.0f, -0.15f, -0.20f};
    for (int i = 0; i < AI_NUM_ACTIONS; ++i) {
        bAct_[i] = actBiasInit[i] + randSigned(0.05f);
        for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
            wAct_[i][j] = randSigned(s3);
        }
    }
}

void NeuralTacticalAI::encodeFeatures(const AIInputFeatures& feat, float out[AI_INPUT_DIM]) const {
    float denom = totalRounds_ > 0 ? static_cast<float>(totalRounds_) : 1.0f;
    out[0] = totalRounds_ > 0 ? static_cast<float>(moveCounts_[0]) / denom : 0.333f;
    out[1] = totalRounds_ > 0 ? static_cast<float>(moveCounts_[1]) / denom : 0.333f;
    out[2] = totalRounds_ > 0 ? static_cast<float>(moveCounts_[2]) / denom : 0.333f;

    for (int i = 0; i < 3; ++i) {
        out[3 + i] = (feat.lastMoves[i] >= 0 && feat.lastMoves[i] < AI_NUM_MOVES)
            ? (static_cast<float>(feat.lastMoves[i]) - 1.0f)
            : 0.0f;
    }

    out[6] = clampf(feat.attackFreq, 0.0f, 1.0f);
    out[7] = clampf(feat.defenseFreq, 0.0f, 1.0f);
    out[8] = clampf(feat.hpGap, -1.0f, 1.0f);

    out[9] = clampf(feat.playerCombo, 0.0f, 1.0f);
    out[10] = clampf(feat.aiCombo, 0.0f, 1.0f);
    out[11] = clampf(feat.battleRhythm, 0.0f, 1.0f);

    out[12] = clampf(feat.roundProgress, 0.0f, 1.0f);
    out[13] = clampf(feat.aiEnergy, 0.0f, 1.0f) * 0.75f + (static_cast<float>(currentStance_) / 3.0f) * 0.25f;
}

int32_t NeuralTacticalAI::sampleCategorical(const float* probs, int32_t n) {
    float r = nextFloat();
    float acc = 0.0f;
    int32_t lastPositive = 0;
    for (int32_t i = 0; i < n; ++i) {
        if (probs[i] > 0.0f) {
            lastPositive = i;
            acc += probs[i];
            if (r < acc) return i;
        }
    }
    return lastPositive;
}

AIDecision NeuralTacticalAI::decide(const AIInputFeatures& feat) {
    currentStance_ = clampi(feat.currentStance, 0, 3);
    encodeFeatures(feat, lastInput_);

    for (int i = 0; i < AI_HIDDEN1_DIM; ++i) {
        float sum = b1_[i];
        for (int j = 0; j < AI_INPUT_DIM; ++j) {
            sum += w1_[i][j] * lastInput_[j];
        }
        lastH1_[i] = sum > 0.0f ? sum : 0.1f * sum;
    }

    for (int i = 0; i < AI_HIDDEN2_DIM; ++i) {
        float sum = b2_[i];
        for (int j = 0; j < AI_HIDDEN1_DIM; ++j) {
            sum += w2_[i][j] * lastH1_[j];
        }
        lastH2_[i] = std::tanh(sum);
    }

    float moveLogits[AI_NUM_MOVES];
    for (int i = 0; i < AI_NUM_MOVES; ++i) {
        float sum = bMove_[i];
        for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
            sum += wMove_[i][j] * lastH2_[j];
        }
        moveLogits[i] = sum;
    }

    float validActLogits[2] = {bAct_[0], bAct_[4]};
    for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
        validActLogits[0] += wAct_[0][j] * lastH2_[j];
        validActLogits[1] += wAct_[4][j] * lastH2_[j];
    }

    float dynamicTemp = clampf(temperature_ + (feat.battleRhythm - 0.5f) * 0.25f, 0.55f, 1.25f);
    softmax(moveLogits, lastMoveProbs_, AI_NUM_MOVES, dynamicTemp);

    float validActProbs[2] = {1.0f, 0.0f};
    softmax(validActLogits, validActProbs, 2, dynamicTemp);
    lastActProbs_[0] = validActProbs[0];
    lastActProbs_[1] = 0.0f;
    lastActProbs_[2] = 0.0f;
    lastActProbs_[3] = 0.0f;
    lastActProbs_[4] = validActProbs[1];

    lastChosenMove_ = sampleCategorical(lastMoveProbs_, AI_NUM_MOVES);
    lastChosenAction_ = sampleCategorical(lastActProbs_, AI_NUM_ACTIONS);

    if (lastChosenAction_ == 4) {
        int32_t nextStance = (currentStance_ + 1 + (lastH2_[0] > 0.0f ? 0 : 1)) % 4;
        currentStance_ = nextStance;
    }

    AIDecision decision{};
    decision.move = lastChosenMove_;
    decision.action = lastChosenAction_;
    decision.stance = currentStance_;
    decision.confidence = clampf(lastMoveProbs_[lastChosenMove_], 0.25f, 0.99f);
    std::memcpy(decision.moveProbs, lastMoveProbs_, sizeof(lastMoveProbs_));
    std::memcpy(decision.actionProbs, lastActProbs_, sizeof(lastActProbs_));
    return decision;
}

void NeuralTacticalAI::learnFromOutcome(int32_t playerMove, int32_t , float reward) {
    if (!std::isfinite(reward)) return;
    reward = clampf(reward, -10.0f, 10.0f);

    if (playerMove >= 0 && playerMove < AI_NUM_MOVES) {
        if (totalRounds_ >= 1000000) {
            for (int i = 0; i < AI_NUM_MOVES; ++i) moveCounts_[i] >>= 1;
            totalRounds_ >>= 1;
        }
        moveCounts_[playerMove]++;
        totalRounds_++;
    }

    float advantage = clampf(reward - baselineReward_, -10.0f, 10.0f);
    baselineReward_ = clampf(baselineReward_ * 0.85f + reward * 0.15f, -10.0f, 10.0f);

    const float lr = 0.065f;
    const float supLr = 0.045f;
    const int32_t idealCounter = (playerMove >= 0 && playerMove < AI_NUM_MOVES) ? counterOf(playerMove) : lastChosenMove_;

    float dH2[AI_HIDDEN2_DIM];
    std::memset(dH2, 0, sizeof(dH2));

    for (int i = 0; i < AI_NUM_MOVES; ++i) {
        float pgGrad = ((i == lastChosenMove_ ? 1.0f : 0.0f) - lastMoveProbs_[i]) * advantage * lr;
        float supGrad = ((i == idealCounter ? 1.0f : 0.0f) - lastMoveProbs_[i]) * supLr;
        float grad = clampf(pgGrad + supGrad, -0.25f, 0.25f);
        bMove_[i] = clampf(bMove_[i] + grad, -3.0f, 3.0f);
        for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
            dH2[j] += grad * wMove_[i][j];
            wMove_[i][j] = clampf(wMove_[i][j] + grad * lastH2_[j], -3.0f, 3.0f);
        }
    }

    const int32_t validActions[2] = {0, 4};
    for (int k = 0; k < 2; ++k) {
        int32_t i = validActions[k];
        float grad = clampf(((i == lastChosenAction_ ? 1.0f : 0.0f) - lastActProbs_[i]) * advantage * lr, -0.2f, 0.2f);
        bAct_[i] = clampf(bAct_[i] + grad, -3.0f, 3.0f);
        for (int j = 0; j < AI_HIDDEN2_DIM; ++j) {
            dH2[j] += grad * wAct_[i][j];
            wAct_[i][j] = clampf(wAct_[i][j] + grad * lastH2_[j], -3.0f, 3.0f);
        }
    }

    float dH1[AI_HIDDEN1_DIM];
    std::memset(dH1, 0, sizeof(dH1));
    for (int i = 0; i < AI_HIDDEN2_DIM; ++i) {
        float dtanh = (1.0f - lastH2_[i] * lastH2_[i]) * dH2[i];
        b2_[i] = clampf(b2_[i] + dtanh * 0.5f, -3.0f, 3.0f);
        for (int j = 0; j < AI_HIDDEN1_DIM; ++j) {
            dH1[j] += dtanh * w2_[i][j];
            w2_[i][j] = clampf(w2_[i][j] + dtanh * lastH1_[j] * 0.5f, -3.0f, 3.0f);
        }
    }

    for (int i = 0; i < AI_HIDDEN1_DIM; ++i) {
        float drelu = (lastH1_[i] > 0.0f ? 1.0f : 0.1f) * dH1[i];
        b1_[i] = clampf(b1_[i] + drelu * 0.35f, -3.0f, 3.0f);
        for (int j = 0; j < AI_INPUT_DIM; ++j) {
            w1_[i][j] = clampf(w1_[i][j] + drelu * lastInput_[j] * 0.35f, -3.0f, 3.0f);
        }
    }

    temperature_ = clampf(temperature_ + (reward < 0.0f ? 0.02f : -0.01f), 0.62f, 1.12f);
}

}
