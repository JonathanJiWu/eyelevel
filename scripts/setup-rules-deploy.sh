#!/usr/bin/env bash
# One-time Google Cloud setup for publishing Firestore rules and indexes from
# GitHub Actions (.github/workflows/firestore-rules.yml). Run it in Google
# Cloud Shell (https://shell.cloud.google.com), signed in as an owner of the
# Firebase project:
#
#   git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
#   bash eyelevel/scripts/setup-rules-deploy.sh
#
# It creates these, or brings them up to date if they already exist, so it's
# safe to run again:
#  - a service account, github-firestore-rules, that can change Firestore
#    rules and indexes and nothing else (it can't read or write any data);
#  - a workload identity pool and provider that accept GitHub's identity tokens
#    only from this repository, in its firestore-rules environment, on master;
#  - permission for exactly those jobs to act as the service account.
# No key is created or stored anywhere. At the end it prints the variable to
# add to the firestore-rules environment on GitHub.
set -euo pipefail

PROJECT="${1:-eyelevel-2025}"
REPO="JonathanJiWu/eyelevel"
REPO_ID="951443937" # GitHub's id for the repository: unlike its name, it can't be taken over
ENVIRONMENT="firestore-rules"
BRANCH="refs/heads/master"
# Keep these names in step with .github/workflows/firestore-rules.yml.
ACCOUNT_ID="github-firestore-rules"
POOL="github"
PROVIDER="eyelevel"
LOOKUP_ROLE="firebaseProjectLookup"

ACCOUNT="$ACCOUNT_ID@$PROJECT.iam.gserviceaccount.com"
# What `firebase deploy --only firestore:rules,firestore:indexes` calls, and no more:
#  - Firebase Rules Admin: check, upload and release the rules;
#  - Cloud Datastore Index Admin: list, create and update indexes and field settings;
#  - Service Usage Consumer: check that the Firestore API is on;
#  - firebase.projects.get (the custom role below): the CLI's own permission check asks for it.
# None of them can read or write documents.
ROLES=(
  roles/firebaserules.admin
  roles/datastore.indexAdmin
  roles/serviceusage.serviceUsageConsumer
  "projects/$PROJECT/roles/$LOOKUP_ROLE"
)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
exists() { "$@" > /dev/null 2>&1; }

say "Setting up rules publishing for $PROJECT"
echo "Trusted: $REPO, environment $ENVIRONMENT, ${BRANCH#refs/heads/} only."
if ! NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || [ -z "$NUMBER" ]; then
  echo "Can't open the project $PROJECT. Sign in to Cloud Shell with the Google account that owns it." >&2
  exit 1
fi

say "Turning on the APIs this uses"
gcloud services enable --project="$PROJECT" \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com \
  serviceusage.googleapis.com firebaserules.googleapis.com firestore.googleapis.com

say "Service account $ACCOUNT"
if ! exists gcloud iam service-accounts describe "$ACCOUNT" --project="$PROJECT"; then
  gcloud iam service-accounts create "$ACCOUNT_ID" --project="$PROJECT" \
    --display-name="GitHub: publish Firestore rules" \
    --description="Used by $REPO's Publish Firestore rules workflow after approval. Changes Firestore rules and indexes only."
fi

say "Custom role $LOOKUP_ROLE (firebase.projects.get, nothing else)"
if exists gcloud iam roles describe "$LOOKUP_ROLE" --project="$PROJECT"; then
  gcloud iam roles update "$LOOKUP_ROLE" --project="$PROJECT" --permissions=firebase.projects.get --quiet > /dev/null
else
  gcloud iam roles create "$LOOKUP_ROLE" --project="$PROJECT" --title="Firebase project lookup" \
    --description="Look up the Firebase project, nothing else. For the Firebase CLI's permission check." \
    --permissions=firebase.projects.get --stage=GA --quiet > /dev/null
fi

say "Giving the service account its roles"
for role in "${ROLES[@]}"; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$ACCOUNT" \
    --role="$role" --condition=None --quiet > /dev/null
  echo "  $role"
done

say "Workload identity pool $POOL and provider $PROVIDER"
if ! exists gcloud iam workload-identity-pools describe "$POOL" --project="$PROJECT" --location=global; then
  gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global \
    --display-name="GitHub Actions"
fi
provider_settings=(
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL"
  --display-name="$REPO"
  --issuer-uri="https://token.actions.githubusercontent.com"
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.environment=assertion.environment,attribute.ref=assertion.ref"
  --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.environment == '$ENVIRONMENT' && assertion.ref == '$BRANCH'"
)
if exists gcloud iam workload-identity-pools providers describe "$PROVIDER" --project="$PROJECT" \
  --location=global --workload-identity-pool="$POOL"; then
  gcloud iam workload-identity-pools providers update-oidc "$PROVIDER" "${provider_settings[@]}"
else
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" "${provider_settings[@]}"
fi

say "Letting those GitHub jobs act as the service account"
gcloud iam service-accounts add-iam-policy-binding "$ACCOUNT" --project="$PROJECT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID" \
  --quiet > /dev/null

say "Google's side is done. Now on GitHub:"
cat << EOF
  Open https://github.com/$REPO/settings/environments and choose $ENVIRONMENT
  (or create it: New environment, named $ENVIRONMENT). Then:
   - Required reviewers: add yourself, and leave "Prevent self-review" off.
   - Deployment branches and tags: Selected branches and tags, then add master.
   - Environment variables: add GCP_PROJECT_NUMBER with the value $NUMBER
Then open the Actions tab, choose "Publish Firestore rules", Run workflow, and
approve it when GitHub asks.

New permissions can take a few minutes to reach Google's servers. If the first
run fails with a permission error, run it again in five minutes.
EOF
