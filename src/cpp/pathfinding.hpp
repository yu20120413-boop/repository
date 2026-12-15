#pragma once
#include <cstdint>

namespace rps {

constexpr int GRID_W = 20;
constexpr int GRID_H = 12;
constexpr int GRID_CELLS = GRID_W * GRID_H;
constexpr int MAX_PATH_LEN = GRID_CELLS;

class PathfindingEngine {
public:
    void initDefaultMap();
    void setCell(int32_t x, int32_t y, uint8_t blocked);
    uint8_t isBlocked(int32_t x, int32_t y) const;
    int32_t findPath(int32_t startX, int32_t startY, int32_t goalX, int32_t goalY);

    const int32_t* getPathBuffer() const { return pathCoords_; }
    const uint8_t* getGridData() const { return grid_; }

private:
    uint8_t grid_[GRID_CELLS]{};
    int32_t gScore_[GRID_CELLS]{};
    int32_t fScore_[GRID_CELLS]{};
    int32_t cameFrom_[GRID_CELLS]{};
    uint8_t closed_[GRID_CELLS]{};
    uint8_t inOpen_[GRID_CELLS]{};
    int32_t openList_[GRID_CELLS]{};
    int32_t pathCoords_[MAX_PATH_LEN * 2]{};
};

}
