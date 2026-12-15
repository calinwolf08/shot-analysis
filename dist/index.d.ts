/**
 * Basketball Shot Form Analysis Module
 *
 * A TypeScript module that uses MediaPipe pose detection to analyze
 * basketball shooting form from video input.
 */
export type { VideoFrame, FrameMetadata, ShootingHand, TimingUnit, NumericRange, Point2D, Point3D, PoseLandmark, PoseLandmarks, ShotPhase, FrameRange, MetricValue, ComparisonStatus, MetricPriority, LandmarkIndex, } from "./types";
export { LANDMARK_INDICES, TOTAL_LANDMARKS } from "./types";
export type { MetricTarget, FormProfile, AnalysisConfig, ValidatedAnalysisConfig, SafeValidateResult, HandednessMapping, } from "./config";
export { validateConfig, safeValidateConfig, createConfig, createDefaultConfig, getHandednessMapping, DEFAULT_CONFIG, analysisConfigSchema, shootingHandSchema, timingUnitSchema, formProfileSchema, metricTargetSchema, metricPrioritySchema, numericRangeSchema, } from "./config";
export { calculateAngle, calculateDistance, calculateDistance2D, normalizeToBodyScale, calculateRelativePosition, movingAverage, movingAveragePoint3D, smoothLandmarkSequence, } from "./utils";
export type { FrameProvider, MediaStreamProviderOptions, VideoElementProviderOptions, } from "./providers";
export { VideoFileProvider, createVideoFileProvider, VideoFileNotFoundError, VideoFileCorruptedError, UnsupportedVideoFormatError, MediaStreamProvider, createMediaStreamProvider, MediaStreamEndedError, MediaStreamInactiveError, NoVideoTrackError, VideoElementProvider, createVideoElementProvider, VideoLoadError, InvalidFpsError, } from "./providers";
export type { FrameAnalysis, ShotAnalyzerOptions } from "./analyzer";
export { ShotAnalyzer, createShotAnalyzer, ShotAnalyzerNotInitializedError, ShotAnalyzerAlreadyInitializedError, } from "./analyzer";
export type { ShotAnalysis, VideoMetadata, AnalysisResult, MetricCalculator, MetricCalculatorContext, MetricCalculatorResult, } from "./metrics/types";
export { createEmptyMetricValue, createEmptyShotAnalysis, createEmptyVideoMetadata, createEmptyAnalysisResult, isSuccessfulMetricResult, getAverageMetricConfidence, filterMetricsByConfidence, } from "./metrics/types";
export type { MetricFeedback, MetricComparisonResult, ComparisonSummary, ProfileComparison, ProfileValidationResult, } from "./profiles/types";
export { DEFAULT_FEEDBACK_MESSAGES, createEmptyComparisonSummary, createEmptyProfileComparison, isNumericTarget, isCategoricalTarget, getFeedbackMessage, } from "./profiles/types";
export { ProfileRegistry, getProfileRegistry } from "./profiles/registry";
export { ProfileComparisonEngine, type ProfileComparisonEngineOptions, } from "./profiles/comparison";
export { youthFundamentalsProfile, highSchoolProfile, proFormProfile, builtInProfiles, allBuiltInProfiles, getBuiltInProfile, } from "./profiles";
export { ShotPhase as DetectionShotPhase, SHOT_PHASES, TOTAL_SHOT_PHASES, } from "./detection/types";
export type { PhaseRange, ShotBoundary, ShotPhases, Shot, FrameLabel, ShotDetectionResult, } from "./detection/types";
export { ShotDetector, createShotDetector, type ShotDetectorConfig, } from "./detection";
export { detectOrientation } from "./detection/pose-shot-detector";
export type { Landmark as DetectionLandmark, PoseLandmarks as DetectionPoseLandmarks, } from "./pose/types";
export { MetricOrchestrator, createShootingArmCalculators, createGuideArmCalculators, createBallMetricCalculators, createLowerBodyCalculators, createPostureCalculators, createTimingCalculators, } from "./metrics";
export type { Orientation } from "./metrics/types";
export { poseDataSchema, frameSchema } from "./testing/types";
export type { PoseData, Frame as PoseDataFrame } from "./testing/types";
export { createPoseDetector, type PoseDetectorConfig, type PoseDetectorRuntime, } from "./pose/factory";
export { extractShotMetrics, metricsForShot, keyframeFramesFromPoseData, computeSequencing, computeStructure, } from "./metrics/v2";
export { detectKeyframesFromFrames, poseLandmarksToFrames, } from "./detection/keyframe-phases";
export type { ShotMetricsV2, SequencingMetrics, StructureMetrics, Measurement, ExtractOptions, Thresholds, MetricThreshold, } from "./metrics/v2";
export { deriveThresholds } from "./metrics/v2";
export { scoreShot } from "./scoring/v2";
export type { ShotScore, CategoryScore, MetricScore } from "./scoring/v2";
export { flattenMetrics, categoryOf, labelFor, categoryLabel, } from "./metrics/v2";
export type { FlatMetric } from "./metrics/v2";
export { computeSignals, detectEvents, phaseWindows, frameAt, timeAt, LABEL_FOR_EVENT, EVENT_PAD_BEFORE, EVENT_PAD_AFTER, isClippedStartLabel, computeShotMetricsV3, metricsFromSignals, flattenMetricsV3, METRICS_V3_SCHEMA_VERSION, DEFAULT_WORDING, wordingFor, buildTargetsV3, effectiveBand, scoreValue, NEGLIGIBLE_SCORE, LIVE_TARGETS_V3_VERSION, labeledEventFrames, sampleAt, overrideEvents, estimateCameraAngle, widthRatios, DEFAULT_FRONTAL, OPEN_DISAGREEMENT, estimateProportions, } from "./metrics/v3";
export type { ShotSignals, SignalFrame, ShotEvents, EventId, PhaseWindows, ShotMetricsV3, MetricV3, MetricKind, MetricPhase, MetricUnit, LiveTargetsV3, TargetV3, MetricWording, ShotMetricsOptions, CameraAngleEstimate, Proportions, } from "./metrics/v3";
export { KEYFRAMES, CHECKS, BODY_PARTS, CHECK_DEFS, KEYFRAME_NAME, SHOWN_KEYFRAMES, KEYFRAME_LEAD_IN, BODY_PART_NAME, ALL_CHECK_KEYS, checkKey, checkKind, STANDARD_CHECK_KEYS, parseCheckKey, computeShotKeyframes, keyframesFromSignals, keyframeSamples, riseMoment, ballPathAt, resampleUniform, KEYFRAME_SCHEMA_VERSION, KEYFRAME_JOINTS, RISE_HEIGHT, BALL_MOVING_SPEED, ballWaitMs, ballWaitSplit, ballRiseSpeed, legsState, LEGS_RISING, LEGS_STRAIGHT, RISING_WEIGHT, TURNAROUND_MS, buildKeyframeTargets, scoreCheck, KEYFRAME_TARGETS_VERSION, MIN_RAMP, applyCoachTargets, releaseHandsMin, } from "./metrics/keyframes";
export type { Keyframe, CheckId, CheckUnit, BodyPart, CheckDef, KeyframeCheck, KeyframeJoint, KeyframePoints, BallRise, BallWait, LegsState, ShotKeyframes, KeyframeOptions, KeyframeTarget, KeyframeTargets, CheckScore, CheckKind, CoachTarget, CoachTargets, CoachSequencingZone, CoachFaultThreshold, ReleaseHandsWindow, } from "./metrics/keyframes";
export { SEQUENCING_CHECKS, SEQUENCING_DEFS, TOGETHER_MS, HOLD_MS, BOTTOM_MS, DRIVE_MS, computeShotSequencing, sequencingFromSignals, scoreSequencingCheck, checkSequencingZones, zoneValue, ballArrival, legDriveAt, legDrive, legHeightAt, hipsLowest, legHeightSeries, shotSpanMs, SLOWDOWN_FRACTION, RED_SCORE, } from "./metrics/sequencing";
export type { SequencingCheckId, SequencingCheckDef, LegDriveScale, LegDrive, SequencingCheck, SequencingOrder, ShotStyle, ShotSequencing, HandEvent, LegEvent, SequencingZone, SequencingScore, ZoneOrder, ZoneUnit, } from "./metrics/sequencing";
export { FAULTS, faultMeasures, faultFails, checkFaultThresholds, } from "./metrics/faults";
export type { FaultId, FaultMeasure, FaultThreshold, FaultThresholds, } from "./metrics/faults";
export { MAX_VIEW_ANGLE, NEAR_ARM_MARGIN, VIEW_WINDOW_S, checkSideOnView, viewWindow, } from "./metrics/view";
export type { SideOnView, SideOnViewOptions, ViewRejection, } from "./metrics/view";
export type { ProProfiles, ProProfile, PlayerMetric, } from "./pro-reference/build";
//# sourceMappingURL=index.d.ts.map