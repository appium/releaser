#!/usr/bin/env node
import {runCli} from '../build/lib/cli/index.js';

process.exitCode = await runCli(process.argv.slice(2));
