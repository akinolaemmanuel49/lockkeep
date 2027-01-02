import { Stack, useLocalSearchParams } from "expo-router";
import { ProjectDetailScreen } from "../../screens/project-detail-screen";

export default function ProjectDetailRoute() {
  const { slug, name } = useLocalSearchParams<{ slug: string; name?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: name || slug || "Project" }} />
      <ProjectDetailScreen projectSlug={slug ?? ""} />
    </>
  );
}
