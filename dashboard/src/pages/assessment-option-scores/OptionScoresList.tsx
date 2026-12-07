import { useMemo, useState } from "react";
import { useAssessmentOptionScores } from "@/hooks/useAssessmentOptionScores";
import { useAssessmentGroups } from "@/hooks/useAssessmentGroups";
import { PermissionGate } from "@/components/auth/PermissionGate";
import { MainLayout } from "@/components/layout/MainLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  ListOrdered,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function OptionScoresList() {
  const [search, setSearch] = useState("");
  const [groupId, setGroupId] = useState("all");
  const [page, setPage] = useState(1);
  const navigate = useNavigate();

  const { data: groupsResponse } = useAssessmentGroups({ limit: 1000, isActive: true });
  const groups = groupsResponse?.data?.data || [];

  const queryParams = useMemo(() => {
    const params: Record<string, any> = { page, limit: 10 };
    if (search.trim()) params.search = search.trim();
    if (groupId !== "all") params.groupId = groupId;
    return params;
  }, [search, groupId, page]);

  const { data, isLoading } = useAssessmentOptionScores(queryParams);

  const scores = data?.data?.data || [];
  const pagination = data?.data?.meta;

  return (
    <MainLayout title="Option Scores">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <ListOrdered className="h-6 w-6 text-primary" />
              Option Scores
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Manage scores mapped between options and groups
            </p>
          </div>
          <PermissionGate module="assessment_option_scores" action="create">
            <Button onClick={() => navigate("/assessment-option-scores/new")}>
              <Plus className="h-4 w-4 mr-2" />
              Create Option Score
            </Button>
          </PermissionGate>
        </div>

        <Card>
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 mb-4">
              <div className="relative w-full sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search option, question, or group..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="pl-9"
                />
              </div>
              <Select
                value={groupId}
                onValueChange={(val) => {
                  setGroupId(val);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full sm:w-[220px]">
                  <SelectValue placeholder="Filter by group" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Assessment Groups</SelectItem>
                  {groups.map((g: any) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="rounded-md border overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Option & Question</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Group</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Sub-Group</th>
                    <th className="px-4 py-3 font-medium text-center whitespace-nowrap">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {isLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-4 py-3"><Skeleton className="h-4 w-32" /></td>
                        <td className="px-4 py-3"><Skeleton className="h-4 w-24" /></td>
                        <td className="px-4 py-3"><Skeleton className="h-4 w-24" /></td>
                        <td className="px-4 py-3"><Skeleton className="h-4 w-12 mx-auto" /></td>
                      </tr>
                    ))
                  ) : scores.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                        No scores found.
                      </td>
                    </tr>
                  ) : (
                    scores.map((score: any) => (
                      <tr key={score.id} className="hover:bg-muted/50 transition-colors">
                        <td className="px-4 py-3 max-w-[320px]">
                          <div className="font-medium text-foreground truncate" title={score.option?.text}>
                            {score.option?.text || "Unknown Option"}
                          </div>
                          {score.option?.question?.text && (
                            <div
                              className="text-xs text-muted-foreground truncate mt-0.5"
                              title={score.option.question.text}
                            >
                              Q: {score.option.question.text}
                            </div>
                          )}
                          {score.option?.question?.test?.title && (
                            <Badge variant="outline" className="mt-1 text-[10px] px-1.5 py-0 font-normal">
                              {score.option.question.test.title}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{score.group?.name || "Unknown"}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{score.subGroup?.name || "-"}</td>
                        <td className="px-4 py-3 text-center font-bold text-primary whitespace-nowrap">{score.score}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {pagination && pagination.totalPages > 1 && (
              <div className="flex items-center justify-between mt-4">
                <p className="text-sm text-muted-foreground">
                  Showing <span className="font-medium">{(page - 1) * 10 + 1}</span> to{" "}
                  <span className="font-medium">
                    {Math.min(page * 10, pagination.total)}
                  </span>{" "}
                  of <span className="font-medium">{pagination.total}</span> results
                </p>
                <div className="flex gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1 || isLoading}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
                    disabled={page === pagination.totalPages || isLoading}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </MainLayout>
  );
}
