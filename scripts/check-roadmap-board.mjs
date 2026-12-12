import { roadmapJourneys, tasks } from './lib/board.mjs';

async function checkRoadmap() {
  const journeys = roadmapJourneys();
  const board = new Set((await tasks())
    .filter(({ status }) => status !== 'cancelled')
    .map(({ url }) => url.toLowerCase()));

  const mismatches = [];
  for (const { id, issueUrls } of journeys) {
    const count = issueUrls.filter((url) => board.has(url)).length;
    if (count !== 1) mismatches.push(`${id}: ${count === 0 ? 'missing' : 'duplicate'} (${count} board tasks)`);
  }
  console.log(`journeys in the roadmap: ${journeys.length}; with one board task: ${journeys.length - mismatches.length}`);
  for (const mismatch of mismatches) console.error(mismatch);
  return mismatches.length ? 1 : 0;
}

try {
  process.exitCode = await checkRoadmap();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
