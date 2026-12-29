import {
  errorMessage,
  type Account,
  type MeResult,
  type Profile,
} from "@lockkeep/core";
import { createSessionContext } from "@lockkeep/ui";
import { clients, tokens } from "./api";

export const { SessionProvider, useSession } = createSessionContext<
  MeResult,
  Account,
  Profile
>({
  client: clients.personal,
  tokens,
  formatError: errorMessage,
});
