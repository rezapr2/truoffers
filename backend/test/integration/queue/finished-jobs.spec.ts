import { ImportJobStatus, ImportJobType } from '../../../src/common/scraper.enums';
import type { ImportJob } from '../../../src/schemas/import-job.schema';
import { StageAbortedError, type StageOutcome } from '../../../src/scraper/pipeline/pipeline.service';
import { ImportJobsService } from '../../../src/scraper/queue/import-jobs.service';
import { StageRunner } from '../../../src/scraper/queue/stage-runner.service';
import { testModels } from '../../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../../helpers/mongo';

// Whoever sees that a job has finished (the admin's job page, a waiting test) also sees why
describe('a finished job', () => {
  beforeAll(connectTestMongo);
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  /** Runs one stage, and returns its job as it was after each write. */
  async function writesOf(stage: () => StageOutcome): Promise<ImportJob[]> {
    const { jobs: model } = testModels();
    const seen: ImportJob[] = [];
    const watched = new Proxy(model, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (typeof value !== 'function') return value;
        if (key !== 'updateOne' && key !== 'updateMany') return value.bind(target);
        return async (...args: unknown[]) => {
          const result = await value.apply(target, args);
          seen.push((await model.findOne().lean()) as unknown as ImportJob);
          return result;
        };
      },
    });
    const jobs = new ImportJobsService(watched as any);
    const pipeline = { run: async () => stage() };
    const runner = new (StageRunner as any)(jobs, { deadLetterJob: async () => {} }, pipeline, { handles: () => false }, { state: async () => ({}) }, {}, {});
    const { job } = await jobs.createRun({ type: ImportJobType.ANALYSE_SEED_WEBSITE, normalisedUrl: 'https://bella.test/', domain: 'bella.test' });
    await runner.process({ data: { importJobId: job.id }, attemptsMade: 0, opts: { attempts: 1 } }).catch(() => {});
    return seen;
  }
  const throws = (error: Error) => () => {
    throw error;
  };

  it.each<[string, () => StageOutcome, ImportJobStatus, string, string]>([
    ['held', () => ({ held: 'held for provider review' }) as StageOutcome, ImportJobStatus.COMPLETED, 'warn', 'held for provider review'],
    ['complete', () => ({}) as StageOutcome, ImportJobStatus.COMPLETED, 'info', 'Run complete'],
    ['refused', throws(new StageAbortedError('robots.txt disallows /')), ImportJobStatus.FAILED, 'error', 'robots.txt disallows /'],
    ['out of attempts', throws(new Error('The site did not answer')), ImportJobStatus.DEAD_LETTERED, 'error', 'The site did not answer'],
  ])('says so in its log from the moment it is %s', async (_name, stage, status, level, message) => {
    const writes = await writesOf(stage);
    const finished = writes.filter((job) => job.status === status);
    expect(finished.length).toBeGreaterThan(0);
    expect(finished[0].logs).toMatchObject([{ level, message }]);
    // Once: not again by a later write
    expect(writes.at(-1)!.logs).toHaveLength(1);
  });
});
