import { assignmentScore, finalScore, isEligible } from './certificates.utils';

describe('certificate scoring', () => {
  it('averages assignments, counting missing reviews as 0', () => {
    expect(assignmentScore([])).toBeNull();
    expect(assignmentScore([{ max_points: 100, best_score: 80 }, { max_points: 50, best_score: null }])).toBe(40);
    expect(assignmentScore([{ max_points: 10, best_score: 15 }])).toBe(100);
  });

  it('weights tests and assignments', () => {
    expect(finalScore(80, null, 70)).toBe(80);
    expect(finalScore(80, 50, 70)).toBe(71);
    expect(finalScore(90, 100, 100)).toBe(90);
  });

  it('needs every module and the minimum score', () => {
    const base = { completed_modules: 8, total_modules: 8, final_score: 60, min_score: 60 };
    expect(isEligible(base)).toBe(true);
    expect(isEligible({ ...base, completed_modules: 7 })).toBe(false);
    expect(isEligible({ ...base, final_score: 59 })).toBe(false);
    expect(isEligible({ ...base, completed_modules: 0, total_modules: 0 })).toBe(false);
  });
});
