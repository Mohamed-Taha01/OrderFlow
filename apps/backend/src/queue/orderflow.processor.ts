import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ORDERFLOW_QUEUE } from './queue.constants';

@Processor(ORDERFLOW_QUEUE)
export class OrderflowProcessor extends WorkerHost {
  private readonly logger = new Logger(OrderflowProcessor.name);

  async process(job: Job): Promise<void> {
    this.logger.error(`No handler for job ${job.name}`);
    throw new Error(`Unknown job: ${job.name}`);
  }
}
