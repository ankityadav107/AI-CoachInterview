"use client";

import { useEffect, useRef, useState } from "react";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { HeroSection } from "@/components/landing/HeroSection";
import { TopicPreviewGrid } from "@/components/landing/TopicPreviewGrid";
import { InterviewSetupCard } from "@/components/setup/InterviewSetupCard";
import { warmUpBackend } from "@/lib/api";
import { PREDEFINED_TOPICS } from "@/lib/constants";

export default function HomePage() {
  const [selectedTopicOption, setSelectedTopicOption] = useState<string>(
    PREDEFINED_TOPICS[0]
  );
  const topicTriggerRef = useRef<HTMLButtonElement>(null);
  const warmedUpRef = useRef(false);

  useEffect(() => {
    if (warmedUpRef.current) return;
    warmedUpRef.current = true;
    warmUpBackend();
  }, []);

  function scrollToConfiguration(focusTrigger = false) {
    const el = document.getElementById("configure");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (focusTrigger) {
      window.setTimeout(() => {
        topicTriggerRef.current?.focus();
      }, 250);
    }
  }

  function handleSelectPreviewTopic(topic: string) {
    setSelectedTopicOption(topic);
    scrollToConfiguration(false);
  }

  return (
    <div className="space-y-6 pb-8">
      <HeroSection onStartClick={() => scrollToConfiguration(true)} />
      <InterviewSetupCard
        selectedTopicOption={selectedTopicOption}
        onTopicOptionChange={setSelectedTopicOption}
        topicTriggerRef={topicTriggerRef}
      />
      <TopicPreviewGrid
        selectedTopic={selectedTopicOption}
        onSelectTopic={handleSelectPreviewTopic}
      />
      <FeaturesSection />
    </div>
  );
}
