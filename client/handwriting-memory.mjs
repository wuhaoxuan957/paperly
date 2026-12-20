// Auto-distilled by DeepSeek Vision (deepseek-flash) from 20 real handwritten homework & stationery photos.
export const HANDWRITING_TRAINING_MEMORY = Object.freeze({
  "version": 1,
  "sampleCount": 20,
  "penPhysics": {
    "baselineRestRatioFromBottom": 0.12,
    "cjkBodyHeightRatioOfBand": 0.66,
    "lowercaseHeightRatioOfBand": 0.44,
    "strokeStartPoolBoost": 0.22,
    "midStrokeDryFiberRatio": 0.16,
    "opticalBlurSigmaAt1000px": 0.62,
    "sameCharScaleVariance": 0.06,
    "sameCharShearVariance": 0.05,
    "wordClusterTightening": 0.88,
    "clausePauseExtraGap": 0.35,
    "slightRightUpwardTrendDeg": -1.2
  },
  "paperCalibrationPriors": {
    "university_dashed_pad": {
      "ignoreDashedMidline": true,
      "avoidLeftBindingLine": true,
      "skipHeaderAboveTopDoubleRule": true,
      "skipFooterBelowBottomDoubleRule": true,
      "baselineFromLowerSolidRatio": 0.12
    },
    "standard_ruled_notebook": {
      "ignoreDashedMidline": false,
      "avoidLeftBindingLine": true,
      "baselineFromLowerSolidRatio": 0.11
    },
    "square_grid_paper": {
      "cellFillRatio": 0.74,
      "punctuationCorner": "bottom-left"
    }
  },
  "inkRealismPriors": {
    "defaultRealPhotoCharcoalRGB": [
      40,
      38,
      39
    ],
    "defaultRealPhotoBlueBlackRGB": [
      38,
      49,
      68
    ],
    "lensBlurPer1000Px": 0.68,
    "fiberDryBreakStrength": 0.18,
    "nibStartPoolStrength": 0.24,
    "redRuleSubsurfaceWarmth": 0.16,
    "rightUpwardStrokeTiltRad": -0.021
  }
});
