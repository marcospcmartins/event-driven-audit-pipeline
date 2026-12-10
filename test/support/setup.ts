import 'reflect-metadata';
import { Logger } from '@nestjs/common';

// Keep test output readable; failures are asserted, not logged.
Logger.overrideLogger(false);
