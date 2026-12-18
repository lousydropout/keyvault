import { awsUrl, validateOffer, type S3Offer } from "../../../shared/s3Setup";
import { protectedStore } from "../sync/browserJournal";
import { pendingS3Field } from "../utils/localVault";

type Pending = { item?: S3Offer; action?: string };

// A single encrypted draft per local profile. Never return the AWS key to rendering code.
export function pendingS3() {
  const store = protectedStore<Pending>(pendingS3Field, {});
  const changed = () => new Error("Pending setup changed");
  return {
    save(item: S3Offer, action: string) {
      return store.update(draft => {
        if (draft.item || !item.pending) throw changed();
        draft.item = validateOffer(item);
        draft.action = action;
      });
    },
    preview() {
      return store.update(draft => {
        if (!draft.item) return;
        const item = validateOffer(draft.item);
        return { account: item.account, region: item.region, url: awsUrl(item),
          code: item.proof.slice(0, 8), action: draft.action };
      });
    },
    read(url: string, action: string) {
      return store.update(draft => {
        const item = validateOffer(draft.item);
        if (awsUrl(item) !== url || draft.action !== action) throw changed();
        return item;
      });
    },
    clear(url: string) {
      return store.update(draft => {
        if (awsUrl(validateOffer(draft.item)) !== url) throw changed();
        delete draft.item;
        delete draft.action;
      });
    },
  };
}
