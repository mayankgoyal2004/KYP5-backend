/**
 * Deterministic Question Shuffling & Pool Sampling Engine
 *
 * KYP5 Question Bank Feature:
 * Allows tests to configure a question bank (e.g. 150-200+ questions) and specify
 * `questionsToDisplay` (e.g. 80 questions).
 *
 * For each student attempt, questions are deterministically hashed and shuffled using the
 * attempt ID as the stable seed. This guarantees:
 * 1. An individual attempt always receives the exact same subset and ordering of questions,
 *    even across browser refreshes, disconnects, answers, and result calculations.
 * 2. Every new attempt by any student generates a fresh randomized pseudo-random sample
 *    and shuffle from the bank, preventing fraud and reducing question predictability.
 */

export function getStableQuestionSortValue(attemptId: string, questionId: string): number {
  const seed = `${attemptId}:${questionId}`;
  let hash = 0;

  for (let index = 0; index < seed.length; index++) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }

  return hash;
}

export function getAttemptQuestions<T extends { id: string; order?: number | null }>(
  questions: T[],
  attemptId: string,
  shouldShuffle: boolean = true,
  questionsToDisplay?: number | null
): T[] {
  if (!questions || !Array.isArray(questions)) return [];

  let ordered = [...questions];

  if (shouldShuffle) {
    ordered.sort((left, right) => {
      const hashDiff =
        getStableQuestionSortValue(attemptId, left.id) -
        getStableQuestionSortValue(attemptId, right.id);

      if (hashDiff !== 0) {
        return hashDiff;
      }

      return (left.order ?? 0) - (right.order ?? 0);
    });
  } else {
    ordered.sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
  }

  if (
    questionsToDisplay !== null &&
    questionsToDisplay !== undefined &&
    typeof questionsToDisplay === "number" &&
    questionsToDisplay > 0 &&
    questionsToDisplay < ordered.length
  ) {
    return ordered.slice(0, questionsToDisplay);
  }

  return ordered;
}
