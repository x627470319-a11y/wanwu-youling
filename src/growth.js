import { achievements, levels, specialBadges } from './data';

export function uniqueSpecies(records) {
  return [
    ...new Set(
      records
        .filter((record) => record.identificationStatus !== 'uncertain')
        .map((record) => record.speciesId || record.speciesName)
        .filter(Boolean),
    ),
  ];
}

export function calculateGrowth(records) {
  const sorted = [...records].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const speciesIds = uniqueSpecies(records);
  const speciesCount = speciesIds.length;
  const categorySets = {};

  records
    .filter((record) => record.identificationStatus !== 'uncertain')
    .forEach((record) => {
    const category = record.category || '其他';
    if (!categorySets[category]) categorySets[category] = new Set();
    categorySets[category].add(record.speciesId || record.speciesName);
    });

  const categoryCounts = Object.fromEntries(
    Object.entries(categorySets).map(([category, set]) => [category, set.size])
  );

  let safeObservationStreak = 0;
  for (const record of sorted) {
    if (!record.safeObservation) break;
    safeObservationStreak += 1;
  }

  const summary = {
    totalObservations: records.length,
    observedSpeciesCount: speciesCount,
    categoryCounts,
    nightObservationCount: records.filter((record) => record.scene === 'night').length,
    nearbyObservationCount: records.filter((record) => record.scene === 'nearby').length,
    safeObservationCount: records.filter((record) => record.safeObservation).length,
    safeObservationStreak,
  };

  const unlockedAchievements = achievements.filter((achievement) => speciesCount >= 1);
  const unlockedLevels = levels.filter((level) => speciesCount >= level.threshold);
  const unlockedBadges = specialBadges.filter((badge) => badge.test(summary));
  const nextLevel = levels.find((level) => speciesCount < level.threshold) || null;
  const currentLevel = unlockedLevels[unlockedLevels.length - 1] || null;

  return {
    ...summary,
    unlockedAchievements,
    unlockedLevels,
    unlockedBadges,
    nextLevel,
    currentLevel,
  };
}
