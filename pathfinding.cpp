#include "pathfinding.hpp"
#include "math_utils.hpp"
#include <cstring>

namespace rps {

namespace {
inline int32_t heuristic(int32_t x1, int32_t y1, int32_t x2, int32_t y2) {
    int32_t dx = iabs_safe(x1 - x2);
    int32_t dy = iabs_safe(y1 - y2);
    int32_t mn = dx < dy ? dx : dy;
    int32_t mx = dx > dy ? dx : dy;
    return mx * 10 + mn * 4;
}
}

void PathfindingEngine::initDefaultMap() {
    std::memset(grid_, 0, sizeof(grid_));

    setCell(9, 4, 1); setCell(10, 4, 1);
    setCell(9, 7, 1); setCell(10, 7, 1);
    setCell(5, 2, 1); setCell(14, 2, 1);
    setCell(5, 9, 1); setCell(14, 9, 1);
}

void PathfindingEngine::setCell(int32_t x, int32_t y, uint8_t blocked) {
    if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return;
    grid_[y * GRID_W + x] = blocked ? 1 : 0;
}

uint8_t PathfindingEngine::isBlocked(int32_t x, int32_t y) const {
    if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return 1;
    return grid_[y * GRID_W + x];
}

int32_t PathfindingEngine::findPath(int32_t startX, int32_t startY, int32_t goalX, int32_t goalY) {
    if (startX < 0 || startX >= GRID_W || startY < 0 || startY >= GRID_H) return 0;
    if (goalX < 0 || goalX >= GRID_W || goalY < 0 || goalY >= GRID_H) return 0;
    if (isBlocked(startX, startY) || isBlocked(goalX, goalY)) return 0;
    if (startX == goalX && startY == goalY) {
        pathCoords_[0] = startX;
        pathCoords_[1] = startY;
        return 1;
    }

    constexpr int32_t INF = 100000000;
    for (int32_t i = 0; i < GRID_CELLS; ++i) {
        gScore_[i] = INF;
        fScore_[i] = INF;
        cameFrom_[i] = -1;
        closed_[i] = 0;
        inOpen_[i] = 0;
    }

    int32_t startIdx = startY * GRID_W + startX;
    int32_t goalIdx = goalY * GRID_W + goalX;

    gScore_[startIdx] = 0;
    fScore_[startIdx] = heuristic(startX, startY, goalX, goalY);

    int32_t openCount = 0;
    auto pushHeap = [&](int32_t nodeIdx) {
        int32_t pos = openCount++;
        openList_[pos] = nodeIdx;
        while (pos > 0) {
            int32_t parent = (pos - 1) >> 1;
            if (fScore_[openList_[pos]] < fScore_[openList_[parent]]) {
                int32_t tmp = openList_[pos];
                openList_[pos] = openList_[parent];
                openList_[parent] = tmp;
                pos = parent;
            } else {
                break;
            }
        }
    };

    auto popHeap = [&]() -> int32_t {
        int32_t top = openList_[0];
        openList_[0] = openList_[--openCount];
        int32_t pos = 0;
        while (true) {
            int32_t left = (pos << 1) + 1;
            int32_t right = left + 1;
            int32_t smallest = pos;
            if (left < openCount && fScore_[openList_[left]] < fScore_[openList_[smallest]]) smallest = left;
            if (right < openCount && fScore_[openList_[right]] < fScore_[openList_[smallest]]) smallest = right;
            if (smallest == pos) break;
            int32_t tmp = openList_[pos];
            openList_[pos] = openList_[smallest];
            openList_[smallest] = tmp;
            pos = smallest;
        }
        return top;
    };

    pushHeap(startIdx);
    inOpen_[startIdx] = 1;

    static constexpr int32_t DX[8] = {1, -1, 0, 0, 1, 1, -1, -1};
    static constexpr int32_t DY[8] = {0, 0, 1, -1, 1, -1, 1, -1};
    static constexpr int32_t COST[8] = {10, 10, 10, 10, 14, 14, 14, 14};

    bool found = false;
    while (openCount > 0) {
        int32_t bestIdx = popHeap();
        if (closed_[bestIdx]) continue;
        inOpen_[bestIdx] = 0;

        if (bestIdx == goalIdx) {
            found = true;
            break;
        }

        closed_[bestIdx] = 1;

        int32_t cx = bestIdx % GRID_W;
        int32_t cy = bestIdx / GRID_W;

        for (int32_t d = 0; d < 8; ++d) {
            int32_t nx = cx + DX[d];
            int32_t ny = cy + DY[d];
            if (isBlocked(nx, ny)) continue;

            if (d >= 4 && (isBlocked(cx + DX[d], cy) || isBlocked(cx, cy + DY[d]))) continue;

            int32_t nIdx = ny * GRID_W + nx;
            if (closed_[nIdx]) continue;

            int32_t tentativeG = gScore_[bestIdx] + COST[d];
            if (tentativeG < gScore_[nIdx]) {
                cameFrom_[nIdx] = bestIdx;
                gScore_[nIdx] = tentativeG;
                fScore_[nIdx] = tentativeG + heuristic(nx, ny, goalX, goalY);
                if (openCount < GRID_CELLS) {
                    pushHeap(nIdx);
                    inOpen_[nIdx] = 1;
                }
            }
        }
    }

    if (!found) return 0;

    int32_t rev[MAX_PATH_LEN];
    int32_t len = 0;
    int32_t cur = goalIdx;
    while (cur != -1 && len < MAX_PATH_LEN) {
        rev[len++] = cur;
        cur = cameFrom_[cur];
    }

    for (int32_t i = 0; i < len; ++i) {
        int32_t cell = rev[len - 1 - i];
        pathCoords_[i * 2] = cell % GRID_W;
        pathCoords_[i * 2 + 1] = cell / GRID_W;
    }
    return len;
}

}
