#pragma once
#include <cstdint>

namespace rps {

constexpr int AI_NUM_MOVES = 3;
constexpr int AI_NUM_ACTIONS = 5;
constexpr int AI_INPUT_DIM = 14;
constexpr int AI_HIDDEN1_DIM = 24;
constexpr int AI_HIDDEN2_DIM = 16;
constexpr int AI_HISTORY_CAP = 32;

struct AIDecision {
    int32_t move;
    int32_t action;
    int32_t stance;
    float confidence;
    float moveProbs[AI_NUM_MOVES];
    float actionProbs[AI_NUM_ACTIONS];
};

struct AIInputFeatures {
    int32_t lastMoves[3];
    float attackFreq;
    float defenseFreq;
    float hpGap;
    float playerCombo;
    float aiCombo;
    float battleRhythm;
    float roundProgress;
    float aiEnergy;
    int32_t currentStance;
};

class StandardAI {
public:
    void reset(uint32_t seed);
    void recordPlayerMove(int32_t move);
    AIDecision decide(const AIInputFeatures& feat);

private:
    int32_t history_[AI_HISTORY_CAP]{};
    int32_t historyHead_ = 0;
    int32_t historyCount_ = 0;
    int32_t transitions_[AI_NUM_MOVES][AI_NUM_MOVES]{};
    uint32_t rngState_ = 0x9E3779B9u;

    float nextFloat();
};

class NeuralTacticalAI {
public:
    void reset(uint32_t seed);
    AIDecision decide(const AIInputFeatures& feat);
    void learnFromOutcome(int32_t playerMove, int32_t playerAction, float reward);

private:
    float w1_[AI_HIDDEN1_DIM][AI_INPUT_DIM]{};
    float b1_[AI_HIDDEN1_DIM]{};
    float w2_[AI_HIDDEN2_DIM][AI_HIDDEN1_DIM]{};
    float b2_[AI_HIDDEN2_DIM]{};
    float wMove_[AI_NUM_MOVES][AI_HIDDEN2_DIM]{};
    float bMove_[AI_NUM_MOVES]{};
    float wAct_[AI_NUM_ACTIONS][AI_HIDDEN2_DIM]{};
    float bAct_[AI_NUM_ACTIONS]{};

    float lastInput_[AI_INPUT_DIM]{};
    float lastH1_[AI_HIDDEN1_DIM]{};
    float lastH2_[AI_HIDDEN2_DIM]{};
    float lastMoveProbs_[AI_NUM_MOVES]{};
    float lastActProbs_[AI_NUM_ACTIONS]{};
    int32_t lastChosenMove_ = 0;
    int32_t lastChosenAction_ = 0;
    int32_t currentStance_ = 0;
    float baselineReward_ = 0.0f;
    float temperature_ = 0.85f;
    int32_t moveCounts_[AI_NUM_MOVES]{};
    int32_t totalRounds_ = 0;
    uint32_t rngState_ = 0xA5A5F00Du;

    void initWeights();
    void encodeFeatures(const AIInputFeatures& feat, float out[AI_INPUT_DIM]) const;
    float nextFloat();
    int32_t sampleCategorical(const float* probs, int32_t n);
};

}
