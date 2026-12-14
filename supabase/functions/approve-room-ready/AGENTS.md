# Ready approval
- Verify the caller bearer token and reviewer password on separate clients; never sign in the service client because this would replace its privileged identity.
- Only outlet-authorized Admin/Leader or verified Super Admin reviewers can approve, and the service-only atomic action records cleaner points separately from reviewer identity.

- Dashboard Ready requests use a service-only atomic action and stay visible across dates; direct reviewers use verified caller identity, while ordinary-user immediate approval verifies a separate reviewer password. Confirmation reads stored cleaner and criteria snapshots, never client replacements.
