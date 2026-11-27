import {
  getProjectOptions,
  type ProjectOptionsScope,
} from "@/lib/api/project.api";
import { useQuery } from "@tanstack/react-query";

const useProjectOptions = (scope: ProjectOptionsScope = "owned") => {
  return useQuery({
    queryKey: ["projects", "Options", scope],
    queryFn: () => getProjectOptions(scope),
  });
};

export default useProjectOptions;
