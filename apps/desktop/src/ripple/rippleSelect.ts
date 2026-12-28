import type { QueryClient } from "@tanstack/react-query";
import { allMarcherRowsQueryOptions } from "@/hooks/queries/useMarchers";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";

/** Selects performers by id, as the Ripple tool does those it took or picked */
export const selectById = (
    queryClient: QueryClient,
    ids: readonly number[],
): void =>
    setSelectedMarchers(
        (
            queryClient.getQueryData(allMarcherRowsQueryOptions().queryKey) ??
            []
        ).filter((m) => ids.includes(m.id)),
    );
