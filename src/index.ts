/**
 * Basketball Shot Form Analysis Module
 *
 * A TypeScript module that uses MediaPipe pose detection to analyze
 * basketball shooting form from video input.
 */

// Type exports
export type {
  VideoFrame,
  FrameMetadata,
  ShootingHand,
  TimingUnit,
  NumericRange,
  Point2D,
  Point3D,
  PoseLandmark,
  PoseLandmarks,
  ShotPhase,
  FrameRange,
  MetricValue,
  ComparisonStatus,
  MetricPriority,
  LandmarkIndex,
} from "./types";

export { LANDMARK_INDICES, TOTAL_LANDMARKS } from "./types";

// Configuration exports
export type {
  MetricTarget,
  FormProfile,
  AnalysisConfig,
  ValidatedAnalysisConfig,
  SafeValidateResult,
  HandednessMapping,
} from "./config";

export {
  validateConfig,
  safeValidateConfig,
  createConfig,
  createDefaultConfig,
  getHandednessMapping,
  DEFAULT_CONFIG,
  analysisConfigSchema,
  shootingHandSchema,
  timingUnitSchema,
  formProfileSchema,
  metricTargetSchema,
  metricPrioritySchema,
  numericRangeSchema,
} from "./config";

// Utility exports
export {
  // Geometry utilities
  calculateAngle,
  calculateDistance,
  calculateDistance2D,
  // Coordinate normalization utilities
  normalizeToBodyScale,
  calculateRelativePosition,
  // Smoothing utilities
  movingAverage,
  movingAveragePoint3D,
  smoothLandmarkSequence,
} from "./utils";

// Frame provider exports
export type {
  FrameProvider,
  MediaStreamProviderOptions,
  VideoElementProviderOptions,
} from "./providers";
export {
  // Video file provider (Node.js)
  VideoFileProvider,
  createVideoFileProvider,
  VideoFileNotFoundError,
  VideoFileCorruptedError,
  UnsupportedVideoFormatError,
  // Media stream provider (browser)
  MediaStreamProvider,
  createMediaStreamProvider,
  MediaStreamEndedError,
  MediaStreamInactiveError,
  NoVideoTrackError,
  // Video element provider (browser - for file uploads)
  VideoElementProvider,
  createVideoElementProvider,
  VideoLoadError,
  // Shared errors
  InvalidFpsError,
} from "./providers";

// Analyzer exports
export type { FrameAnalysis, ShotAnalyzerOptions } from "./analyzer";
export {
  ShotAnalyzer,
  createShotAnalyzer,
  ShotAnalyzerNotInitializedError,
  ShotAnalyzerAlreadyInitializedError,
} from "./analyzer";

// Metrics types exports
export type {
  ShotAnalysis,
  VideoMetadata,
  AnalysisResult,
  MetricCalculator,
  MetricCalculatorContext,
  MetricCalculatorResult,
} from "./metrics/types";

export {
  createEmptyMetricValue,
  createEmptyShotAnalysis,
  createEmptyVideoMetadata,
  createEmptyAnalysisResult,
  isSuccessfulMetricResult,
  getAverageMetricConfidence,
  filterMetricsByConfidence,
} from "./metrics/types";

// Profile exports
export type {
  MetricFeedback,
  MetricComparisonResult,
  ComparisonSummary,
  ProfileComparison,
  ProfileValidationResult,
} from "./profiles/types";

export {
  DEFAULT_FEEDBACK_MESSAGES,
  createEmptyComparisonSummary,
  createEmptyProfileComparison,
  isNumericTarget,
  isCategoricalTarget,
  getFeedbackMessage,
} from "./profiles/types";

export { ProfileRegistry, getProfileRegistry } from "./profiles/registry";

export {
  ProfileComparisonEngine,
  type ProfileComparisonEngineOptions,
} from "./profiles/comparison";

// Built-in profiles
export {
  youthFundamentalsProfile,
  highSchoolProfile,
  proFormProfile,
  builtInProfiles,
  allBuiltInProfiles,
  getBuiltInProfile,
} from "./profiles";

// Detection types exports
export {
  ShotPhase as DetectionShotPhase,
  SHOT_PHASES,
  TOTAL_SHOT_PHASES,
} from "./detection/types";

export type {
  PhaseRange,
  ShotBoundary,
  ShotPhases,
  Shot,
  FrameLabel,
  ShotDetectionResult,
} from "./detection/types";

// Detection pipeline exports (public API for consumers that drive the
// pipeline directly, e.g. replaying recorded pose sequences)
export {
  ShotDetector,
  createShotDetector,
  type ShotDetectorConfig,
} from "./detection";
export { detectOrientation } from "./detection/pose-shot-detector";

// Pose-format types used by the detection pipeline (distinct from the
// metrics-format PoseLandmarks exported above)
export type {
  Landmark as DetectionLandmark,
  PoseLandmarks as DetectionPoseLandmarks,
} from "./pose/types";

// Metrics pipeline exports
export {
  MetricOrchestrator,
  createShootingArmCalculators,
  createGuideArmCalculators,
  createBallMetricCalculators,
  createLowerBodyCalculators,
  createPostureCalculators,
  createTimingCalculators,
} from "./metrics";
export type { Orientation } from "./metrics/types";

// Recorded pose-sequence (fixture) types + schema, for replay consumers
export { poseDataSchema, frameSchema } from "./testing/types";
export type { PoseData, Frame as PoseDataFrame } from "./testing/types";

// Pose detector factory (used by the app's analysis worker with
// locally-hosted assets)
export {
  createPoseDetector,
  type PoseDetectorConfig,
  type PoseDetectorRuntime,
} from "./pose/factory";

// v2 metrics (Sequencing / Structure overhaul) — extraction + measurement types
export {
  extractShotMetrics,
  metricsForShot,
  keyframeFramesFromPoseData,
  computeSequencing,
  computeStructure,
} from "./metrics/v2";
export {
  detectKeyframesFromFrames,
  poseLandmarksToFrames,
} from "./detection/keyframe-phases";
export type {
  ShotMetricsV2,
  SequencingMetrics,
  StructureMetrics,
  Measurement,
  ExtractOptions,
  Thresholds,
  MetricThreshold,
} from "./metrics/v2";
export { deriveThresholds } from "./metrics/v2";
export { scoreShot } from "./scoring/v2";
export type { ShotScore, CategoryScore, MetricScore } from "./scoring/v2";

// v2 flattening + id helpers — the flat `{ id, value, reliable }` shape that
// thresholds and the live deviation targets are keyed by.
export {
  flattenMetrics,
  categoryOf,
  labelFor,
  categoryLabel,
} from "./metrics/v2";
export type { FlatMetric } from "./metrics/v2";

// v3 (in progress): aspect-correct signals + sub-frame events / phase windows.
export {
  computeSignals,
  detectEvents,
  phaseWindows,
  frameAt,
  timeAt,
  LABEL_FOR_EVENT,
  EVENT_PAD_BEFORE,
  EVENT_PAD_AFTER,
  isClippedStartLabel,
  computeShotMetricsV3,
  metricsFromSignals,
  flattenMetricsV3,
  METRICS_V3_SCHEMA_VERSION,
  DEFAULT_WORDING,
  wordingFor,
  buildTargetsV3,
  effectiveBand,
  scoreValue,
  NEGLIGIBLE_SCORE,
  LIVE_TARGETS_V3_VERSION,
  labeledEventFrames,
  sampleAt,
  overrideEvents,
  estimateCameraAngle,
  widthRatios,
  DEFAULT_FRONTAL,
  OPEN_DISAGREEMENT,
  estimateProportions,
} from "./metrics/v3";
export type {
  ShotSignals,
  SignalFrame,
  ShotEvents,
  EventId,
  PhaseWindows,
  ShotMetricsV3,
  MetricV3,
  MetricKind,
  MetricPhase,
  MetricUnit,
  LiveTargetsV3,
  TargetV3,
  MetricWording,
  ShotMetricsOptions,
  CameraAngleEstimate,
  Proportions,
} from "./metrics/v3";

// Keyframe checks (docs/keyframe-review-plan.md): positions at six keyframes.
export {
  KEYFRAMES,
  CHECKS,
  BODY_PARTS,
  CHECK_DEFS,
  KEYFRAME_NAME,
  SHOWN_KEYFRAMES,
  KEYFRAME_LEAD_IN,
  BODY_PART_NAME,
  ALL_CHECK_KEYS,
  checkKey,
  checkKind,
  STANDARD_CHECK_KEYS,
  parseCheckKey,
  computeShotKeyframes,
  keyframesFromSignals,
  keyframeSamples,
  riseMoment,
  ballPathAt,
  resampleUniform,
  KEYFRAME_SCHEMA_VERSION,
  KEYFRAME_JOINTS,
  RISE_HEIGHT,
  BALL_MOVING_SPEED,
  ballWaitMs,
  ballWaitSplit,
  ballRiseSpeed,
  legsState,
  LEGS_RISING,
  LEGS_STRAIGHT,
  RISING_WEIGHT,
  TURNAROUND_MS,
  buildKeyframeTargets,
  scoreCheck,
  KEYFRAME_TARGETS_VERSION,
  MIN_RAMP,
  applyCoachTargets,
  releaseHandsMin,
} from "./metrics/keyframes";
export type {
  Keyframe,
  CheckId,
  CheckUnit,
  BodyPart,
  CheckDef,
  KeyframeCheck,
  KeyframeJoint,
  KeyframePoints,
  BallRise,
  BallWait,
  LegsState,
  ShotKeyframes,
  KeyframeOptions,
  KeyframeTarget,
  KeyframeTargets,
  CheckScore,
  CheckKind,
  CoachTarget,
  CoachTargets,
  CoachSequencingZone,
  CoachFaultThreshold,
  ReleaseHandsWindow,
} from "./metrics/keyframes";

// Sequencing checks (docs/feedback-v2-plan.md): hand events vs leg events.
export {
  SEQUENCING_CHECKS,
  SEQUENCING_DEFS,
  TOGETHER_MS,
  HOLD_MS,
  BOTTOM_MS,
  DRIVE_MS,
  computeShotSequencing,
  sequencingFromSignals,
  scoreSequencingCheck,
  checkSequencingZones,
  zoneValue,
  ballArrival,
  legDriveAt,
  legDrive,
  legHeightAt,
  hipsLowest,
  legHeightSeries,
  shotSpanMs,
  SLOWDOWN_FRACTION,
  RED_SCORE,
} from "./metrics/sequencing";
export type {
  SequencingCheckId,
  SequencingCheckDef,
  LegDriveScale,
  LegDrive,
  SequencingCheck,
  SequencingOrder,
  ShotStyle,
  ShotSequencing,
  HandEvent,
  LegEvent,
  SequencingZone,
  SequencingScore,
  ZoneOrder,
  ZoneUnit,
} from "./metrics/sequencing";

// Faults (docs/feedback-v2-plan.md, Form changes): amounts and thresholds.
export {
  FAULTS,
  faultMeasures,
  faultFails,
  checkFaultThresholds,
} from "./metrics/faults";
export type {
  FaultId,
  FaultMeasure,
  FaultThreshold,
  FaultThresholds,
} from "./metrics/faults";

// Camera view check (docs/feedback-v2-plan.md, Camera view).
export {
  MAX_VIEW_ANGLE,
  NEAR_ARM_MARGIN,
  VIEW_WINDOW_S,
  checkSideOnView,
  viewWindow,
} from "./metrics/view";
export type {
  SideOnView,
  SideOnViewOptions,
  ViewRejection,
} from "./metrics/view";

// Pro reference profiles (written by npm run targets:build:pros).
export type {
  ProProfiles,
  ProProfile,
  PlayerMetric,
} from "./pro-reference/build";
