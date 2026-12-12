import { Metadata } from "next";
import {
  MockActivitiesCard,
  MockProfileCard,
  MockJobsCard,
  MockTasksCard,
  MockQuestionsCard,
} from "@/components/developer/DeveloperContainer";
import { ClearAllDataButton } from "@/components/developer/ClearAllDataButton";
import { GenerateMockDataButton } from "@/components/developer/GenerateMockDataButton";

export const metadata: Metadata = {
  title: "Developer Options | JobSync",
  description: "Developer tools and utilities for development mode",
};

export default function DeveloperPage() {
  return (
    <>
      <div className="col-span-3 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Developer Options
          </h1>
          <p className="text-muted-foreground mt-2">
            Tools for development and testing. Only available in development
            mode.
          </p>
        </div>
        <div className="flex gap-2">
          <GenerateMockDataButton />
          <ClearAllDataButton />
        </div>
      </div>
      <div className="col-start-1 self-start">
        <MockActivitiesCard />
      </div>
      <div className="col-start-2 self-start">
        <MockProfileCard />
      </div>
      <div className="col-start-3 self-start">
        <MockJobsCard />
      </div>
      <div className="col-start-1 self-start">
        <MockTasksCard />
      </div>
      <div className="col-start-2 self-start">
        <MockQuestionsCard />
      </div>
    </>
  );
}
