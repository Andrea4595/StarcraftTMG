# 학습한 후보 고르기: 판 360 (따로 뺀 판 72), 견줌 20540 (배움 16381 / 시험 4159)

한 수 앞 보기 = 가중치 1위: 배움 69.0%, 시험 69.8% (이게 '지금 AI 가중치만'의 맞힌 비율)

- L2 0.1: 배움 71.9%, 시험 72.8%
- L2 0.01: 배움 71.6%, 시험 72.4%
- L2 0.001: 배움 71.6%, 시험 72.5%

고른 L2 0.1. 가중치 (원래 크기):

| 특징 | 가중치 |
|---|---|
| kDeploy | -0.2979 |
| kMove | -0.1775 |
| kHold | -0.5721 |
| kShoot | 0.9167 |
| kCharge | -0.1705 |
| kMelee | 0 |
| kAbility | 0.0701 |
| kMission | -0.522 |
| wRatio | -0.1182 |
| wLog | 0.0757 |
| wTop | 1.4098 |
| combo | 0 |
| moveAssault | -0.419 |
| holdAssault | -0.5721 |
| hpFrac | -0.0921 |
| ptsShare | 0.6638 |
| hero | -0.1146 |
| support | -0.0586 |
| tank | 0.0524 |
| skirmisher | 0.198 |
| artillery | 0.2897 |
| expAfter | -0.0828 |
| expDelta | -0.2188 |
| mkAfter | -0.1366 |
| mkDelta | -0.3693 |
| onMkAfter | 0.0658 |
| inRangeAfter | -0.0531 |
| tgtValue | 0.1782 |
| tgtPriority | 0.2701 |
| tgtFresh | -0.1988 |
| tgtHurt | 0.0105 |
| chargeP | -0.0858 |

뒤집은 판단 1255개 (시험)에서 맞힘: 21.0%
