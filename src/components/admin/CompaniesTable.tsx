"use client";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { Company } from "@/models/job.model";
import {
  Ban,
  Briefcase,
  Building2,
  CircleCheck,
  Eye,
  EyeOff,
  MoreVertical,
  Pencil,
  Trash,
} from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { deleteCompanyById, setCompanyWatched, unblockCompany } from "@/actions/company.actions";
import { toastSuccess, toastError } from "@/lib/toast";
import { DeleteAlertDialog } from "../DeleteAlertDialog";
import { AlertDialog } from "@/models/alertDialog.model";
import { BoardCell } from "./BoardCell";
import { BlockCompanyDialog, type BlockTarget } from "./BlockCompanyDialog";

type CompaniesTableProps = {
  companies: Company[];
  reloadCompanies: () => void;
  editCompany: (id: string) => void;
  scope?: "mine" | "watchlist" | "blocked";
};

function CompaniesTable({
  companies,
  reloadCompanies,
  editCompany,
  scope = "mine",
}: CompaniesTableProps) {
  const [blockTarget, setBlockTarget] = useState<BlockTarget | null>(null);
  const [alert, setAlert] = useState<AlertDialog>({
    openState: false,
    deleteAction: false,
  });

  const onDeleteCompany = (company: Company) => {
    const totalJobs = company._count?.jobsTotal ?? 0;
    if (totalJobs > 0) {
      setAlert({
        openState: true,
        title: "Associated jobs exist!",
        description: `This company has ${totalJobs} associated job${
          totalJobs === 1 ? "" : "s"
        } (applied or not). Remove or reassign them before deleting this company.`,
        deleteAction: false,
      });
    } else {
      setAlert({
        openState: true,
        deleteAction: true,
        itemId: company.id,
      });
    }
  };

  const detailsHref = (id: string) =>
    `/dashboard/admin/companies/${id}${scope === "mine" ? "" : `?scope=${scope}`}`;

  const toggleWatch = async (company: Company) => {
    const next = !company.watched;
    const res = await setCompanyWatched(company.id, next);
    if (res.success) {
      toastSuccess(
        next
          ? `${company.label} added to your watchlist`
          : `${company.label} removed from your watchlist. It stays in your Library.`,
      );
      reloadCompanies();
    } else {
      toastError(res.message);
    }
  };

  const unblock = async (company: Company) => {
    const res = await unblockCompany(company.id);
    if (res.success) {
      toastSuccess(`${company.label} unblocked`);
      reloadCompanies();
    } else {
      toastError(res.message);
    }
  };

  const deleteCompany = async (companyId: string | undefined) => {
    if (companyId) {
      const { res, success, message } = await deleteCompanyById(companyId);
      if (success) {
        toastSuccess(`Company has been deleted successfully`);
        reloadCompanies();
      } else {
        toastError(message);
      }
    }
  };

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="hidden w-[100px] sm:table-cell">
              <span className="sr-only">Company Logo</span>
            </TableHead>
            <TableHead>Company Name</TableHead>
            {scope === "watchlist" ? (
              <>
                <TableHead>Board</TableHead>
                <TableHead>Jobs</TableHead>
                <TableHead>Watched</TableHead>
              </>
            ) : scope === "blocked" ? (
              <>
                <TableHead>Reason</TableHead>
                <TableHead>Blocked</TableHead>
                <TableHead>Total Jobs</TableHead>
              </>
            ) : (
              <>
                <TableHead className="hidden sm:table-cell">Value</TableHead>
                <TableHead>Total Jobs</TableHead>
                <TableHead>Jobs Applied</TableHead>
                <TableHead>Rejected</TableHead>
                <TableHead>Contacts</TableHead>
              </>
            )}
            <TableHead>Actions</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {companies.map((company: Company) => {
            return (
              <TableRow key={company.id}>
                <TableCell className="hidden sm:table-cell">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    alt="Company logo"
                    className="w-8 h-8 rounded-md object-cover"
                    src={company.logoUrl || "/images/jobsync-logo.svg"}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = "/images/jobsync-logo.svg";
                    }}
                  />
                </TableCell>
                <TableCell className="font-medium">
                  <span className="flex items-center gap-1.5">
                    <Link
                      href={detailsHref(company.id)}
                      className="hover:underline underline-offset-4"
                    >
                      {company.label}
                    </Link>
                    {company.watched && (
                      <span
                        title="On your watchlist"
                        className="text-emerald-600 dark:text-emerald-400"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {scope !== "blocked" && company.blockedAt && (
                      <span
                        title={`Blocked: ${company.blockReason}`}
                        className="text-destructive"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {scope !== "watchlist" && company.atsToken && (
                      <BoardCell company={company} />
                    )}
                  </span>
                </TableCell>
                {scope === "watchlist" ? (
                  <>
                    <TableCell>
                      <BoardCell company={company} />
                    </TableCell>
                    <TableCell className="font-medium">
                      {company._count?.jobsTotal ?? 0}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {company.watchedAt
                        ? formatDistanceToNow(new Date(company.watchedAt), {
                            addSuffix: true,
                          })
                        : "—"}
                    </TableCell>
                  </>
                ) : (
                  <>
                    {scope === "blocked" ? (
                      <>
                        <TableCell className="min-w-40 max-w-sm whitespace-pre-wrap break-words">
                          {company.blockReason}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {company.blockedAt && formatDistanceToNow(new Date(company.blockedAt), {
                            addSuffix: true,
                          })}
                        </TableCell>
                      </>
                    ) : (
                      <TableCell className="font-medium hidden sm:table-cell">
                        {company.value}
                      </TableCell>
                    )}
                    <TableCell className="font-medium">
                      {company._count?.jobsTotal ? (
                        <Link
                          href={`/dashboard/myjobs?company=${encodeURIComponent(company.value)}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {company._count.jobsTotal}
                        </Link>
                      ) : (
                        (company._count?.jobsTotal ?? 0)
                      )}
                    </TableCell>
                    {scope === "mine" && (
                      <>
                        <TableCell className="font-medium">
                          {company._count?.jobsApplied ? (
                            <Link
                              href={`/dashboard/myjobs?company=${encodeURIComponent(company.value)}&applied=true`}
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              {company._count.jobsApplied}
                            </Link>
                          ) : (
                            (company._count?.jobsApplied ?? 0)
                          )}
                        </TableCell>
                        <TableCell className="font-medium">
                          {company._count?.jobsRejected ?? 0}
                        </TableCell>
                        <TableCell className="font-medium">
                          {company._count?.contacts ?? 0}
                        </TableCell>
                      </>
                    )}
                  </>
                )}
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button aria-haspopup="true" size="icon" variant="ghost">
                        <MoreVertical className="h-4 w-4" />
                        <span className="sr-only">Toggle menu</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>Actions</DropdownMenuLabel>
                      <DropdownMenuItem className="cursor-pointer" asChild>
                        <Link href={detailsHref(company.id)}>
                          <Building2 className="mr-2 h-4 w-4" />
                          View details
                        </Link>
                      </DropdownMenuItem>
                      {company._count?.jobsApplied ? (
                        <DropdownMenuItem className="cursor-pointer" asChild>
                          <Link
                            href={`/dashboard/myjobs?company=${encodeURIComponent(company.value)}&applied=true`}
                          >
                            <Briefcase className="mr-2 h-4 w-4" />
                            View Jobs
                          </Link>
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        className="cursor-pointer"
                        onClick={() => editCompany(company.id)}
                      >
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit Company
                      </DropdownMenuItem>
                      {company.blockedAt ? (
                        <>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() => setBlockTarget(company)}
                          >
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit reason
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() => unblock(company)}
                          >
                            <CircleCheck className="mr-2 h-4 w-4" />
                            Unblock
                          </DropdownMenuItem>
                        </>
                      ) : (
                        <>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() => toggleWatch(company)}
                          >
                            {company.watched ? (
                              <EyeOff className="mr-2 h-4 w-4" />
                            ) : (
                              <Eye className="mr-2 h-4 w-4" />
                            )}
                            {company.watched ? "Unwatch" : "Watch"}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() => setBlockTarget(company)}
                          >
                            <Ban className="mr-2 h-4 w-4" />
                            Block
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuItem
                        className="text-red-600 cursor-pointer"
                        onClick={() => onDeleteCompany(company)}
                      >
                        <Trash className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <BlockCompanyDialog
        target={blockTarget}
        onClose={() => setBlockTarget(null)}
        onSaved={reloadCompanies}
      />
      <DeleteAlertDialog
        pageTitle="company"
        open={alert.openState}
        onOpenChange={() => setAlert({ openState: false, deleteAction: false })}
        onDelete={() => deleteCompany(alert.itemId)}
        alertTitle={alert.title}
        alertDescription={alert.description}
        deleteAction={alert.deleteAction}
      />
    </>
  );
}

export default CompaniesTable;
