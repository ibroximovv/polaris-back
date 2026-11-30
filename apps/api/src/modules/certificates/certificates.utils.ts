export interface AssignmentScoreInput {
  max_points: number;
  /** Best reviewed score of the student, null when nothing was reviewed yet. */
  best_score: number | null;
}

/** Average of every assignment in percent (a missing review counts as 0); null without assignments. */
export function assignmentScore(assignments: AssignmentScoreInput[]): number | null {
  if (assignments.length === 0) return null;
  const sum = assignments.reduce(
    (acc, item) => acc + (item.max_points > 0 ? Math.min(item.best_score ?? 0, item.max_points) / item.max_points : 0),
    0,
  );
  return Math.round((sum / assignments.length) * 100);
}

/** Weighted final score, 0-100. Tests only when the course has no assignments. */
export function finalScore(testScore: number, assignment: number | null, testWeight: number): number {
  if (assignment === null) return Math.round(testScore);
  return Math.round((testScore * testWeight + assignment * (100 - testWeight)) / 100);
}

export interface EligibilityInput {
  completed_modules: number;
  total_modules: number;
  final_score: number;
  min_score: number;
}

/** Every module done (and there is at least one) and the score is high enough. */
export function isEligible(input: EligibilityInput): boolean {
  return input.total_modules > 0 && input.completed_modules >= input.total_modules && input.final_score >= input.min_score;
}
