// Stable public imports; browser-safe, side-effect-free, no runtime AI.
export {validate,compile,obligations,verify,canonical} from './core.mjs';
export {validateModel,validateInputs} from './workflow/contract.mjs';
export {evaluatePredicate,eligibleCandidates} from './workflow/rules.mjs';
export {validDate,validInstant,validDeadline,describeDeadline} from './temporal.mjs';
export {renderText} from './text-projection.mjs';
