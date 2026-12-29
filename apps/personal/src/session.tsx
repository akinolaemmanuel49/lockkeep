import {
  errorMessage,
  type Account,
  type MeResult,
  type Profile,
} from "@lockkeep/core";
import { createSessionContext } from "@lockkeep/ui";
import { api } from "./api";

export const { SessionProvider, useSession } = createSessionContext<
  MeResult,
  Account,
  Profile
>({
  client: api,
  formatError: errorMessage,
});
