# Ready approval
- Verify the caller bearer token and reviewer password on separate clients; never sign in the service client because this would replace its privileged identity.
- Only outlet-authorized Admin/Leader or verified Super Admin reviewers can approve, and the service-only atomic action records cleaner points separately from reviewer identity.
