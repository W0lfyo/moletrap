// The whole story with a new Zcash wallet that nobody has funded.
import { newWords } from '../../shared/secret.ts';
import { tellStory } from './story.ts';

await tellStory('full-flow', newWords(), 'Empty test wallet, never funded');
