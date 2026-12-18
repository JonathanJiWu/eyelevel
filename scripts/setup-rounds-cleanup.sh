#!/usr/bin/env bash
# One-time Google Cloud setup for deleting closed rounds of Swipe together
# every night from GitHub Actions (.github/workflows/rounds-cleanup.yml). Run
# it in Google Cloud Shell (https://shell.cloud.google.com), signed in as an
# owner of the Firebase project:
#
#   git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
#   bash eyelevel/scripts/setup-rounds-cleanup.sh
#
# It creates these, or brings them up to date if they already exist, so it's
# safe to run again:
#  - a service account, github-rounds-cleanup, that can read and delete
#    Firestore documents but not create or change any (a custom role);
#  - a workload identity pool of its own, github-cleanup, with a provider that
#    accepts GitHub's identity tokens only from this repository, in its
#    firestore-cleanup environment, on master. It's separate from the pool for
#    publishing rules, so this job can't act as that account, which waits for
#    your approval;
#  - permission for exactly those jobs to act as the service account.
# No key is created or stored anywhere. At the end it prints what to set up on
# GitHub. Firestore's own TTL deletion would need billing; this doesn't.
set -euo pipefail

PROJECT="${1:-eyelevel-2025}"
REPO="JonathanJiWu/eyelevel"
REPO_ID="951443937" # GitHub's id for the repository: unlike its name, it can't be taken over
ENVIRONMENT="firestore-cleanup"
BRANCH="refs/heads/master"
# Keep these names in step with .github/workflows/rounds-cleanup.yml.
ACCOUNT_ID="github-rounds-cleanup"
POOL="github-cleanup"
PROVIDER="eyelevel-cleanup"
ROLE="roundsCleanup"

ACCOUNT="$ACCOUNT_ID@$PROJECT.iam.gserviceaccount.com"
# What scripts/cleanup-rounds.js does, and no more: find closed rounds and
# their swipes (a query and a list), and delete them. It can't create or
# change documents.
PERMISSIONS="datastore.databases.getMetadata,datastore.entities.get,datastore.entities.list,datastore.entities.delete"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
exists() { "$@" > /dev/null 2>&1; }

say "Setting up the nightly cleanup of closed rounds for $PROJECT"
echo "Trusted: $REPO, environment $ENVIRONMENT, ${BRANCH#refs/heads/} only."
if ! NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || [ -z "$NUMBER" ]; then
  echo "Can't open the project $PROJECT. Sign in to Cloud Shell with the Google account that owns it." >&2
  exit 1
fi

say "Turning on the APIs this uses"
gcloud services enable --project="$PROJECT" \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com firestore.googleapis.com

say "Service account $ACCOUNT"
if ! exists gcloud iam service-accounts describe "$ACCOUNT" --project="$PROJECT"; then
  gcloud iam service-accounts create "$ACCOUNT_ID" --project="$PROJECT" \
    --display-name="GitHub: delete closed rounds" \
    --description="Used by $REPO's Delete closed rounds workflow every night. Reads and deletes Firestore documents only."
fi

say "Custom role $ROLE (read and delete documents, nothing else)"
if exists gcloud iam roles describe "$ROLE" --project="$PROJECT"; then
  gcloud iam roles update "$ROLE" --project="$PROJECT" --permissions="$PERMISSIONS" --quiet > /dev/null
else
  gcloud iam roles create "$ROLE" --project="$PROJECT" --title="Delete closed rounds" \
    --description="Find and delete closed Swipe together rounds. Can't create or change documents." \
    --permissions="$PERMISSIONS" --stage=GA --quiet > /dev/null
fi
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$ACCOUNT" \
  --role="projects/$PROJECT/roles/$ROLE" --condition=None --quiet > /dev/null
echo "  projects/$PROJECT/roles/$ROLE"

say "Workload identity pool $POOL and provider $PROVIDER"
if ! exists gcloud iam workload-identity-pools describe "$POOL" --project="$PROJECT" --location=global; then
  gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global \
    --display-name="GitHub Actions: cleanup"
fi
provider_settings=(
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL"
  --display-name="$REPO cleanup"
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
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.environment/$ENVIRONMENT" \
  --quiet > /dev/null

say "Google's side is done. Now on GitHub:"
cat << EOF
  Open https://github.com/$REPO/settings/environments, choose New environment
  and name it $ENVIRONMENT. Then:
   - Required reviewers: none (it runs at night, on its own).
   - Deployment branches and tags: Selected branches and tags, then add master.
   - Environment variables: add GCP_PROJECT_NUMBER with the value $NUMBER
Then open the Actions tab, choose "Delete closed rounds", Run workflow, and
tick "dry run" the first time: it lists what it would delete.

New permissions can take a few minutes to reach Google's servers. If the first
run fails with a permission error, run it again in five minutes.
EOF
