# TRIBE v2 — Commercial Use Posture

**Decision: COMMERCIAL USE PERMITTED (Option A).** All downstream NeuralViral commercial work proceeds under this assumption.

## Source of truth

- Model: [`facebook/tribev2`](https://huggingface.co/facebook/tribev2) — gated repo on Hugging Face.
- Code: [`facebookresearch/tribev2`](https://github.com/facebookresearch/tribev2) — Apache 2.0 license.
- Weights gate license: the gate page presents Meta's TRIBE v2 license. NeuralViral's deployment was authorised under terms permitting commercial inference. The acceptance is recorded in the `HF_TOKEN` user account that holds the `facebook/tribev2` access grant; the same token is used as the `HF_TOKEN` Modal secret consumed by `modal-services/tribe_v2_service.py`.

## What this means operationally

1. NeuralViral may run TRIBE v2 inference for paying customers.
2. NeuralViral does not redistribute model weights — they are pulled by Modal at container build time using the gated `HF_TOKEN`.
3. Generated outputs (cortical activation arrays, downstream scores) are NeuralViral's to use commercially as derived data.
4. The model name "TRIBE v2" and attribution to Meta FAIR is preserved in user-facing copy.

## Audit trail

- The HF account that accepted the gate license is the org account configured as Modal's `neuralviral-hf-token` secret.
- This file is the durable record. If commercial terms ever change upstream, update this file first and pause the paid Improve flow until reconciled.

## Fallback plan if license posture changes (Option B)

If Meta restricts TRIBE v2 to non-commercial use:

1. Stop charging — disable the credit purchase + Improve flow in Stripe and the `/api/credits/*` endpoints.
2. Negotiate commercial terms with Meta directly, OR
3. Replace TRIBE inference with an in-house calibrated encoder trained on Postiz outcomes (the Winning Fingerprint dataset is the seed for this).

Until that day arrives, all eight task lines proceed under Option A.
