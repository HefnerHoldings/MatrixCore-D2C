import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Calendar, FileText, Clock, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface Article {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  unpublishAt: string | null;
  categoryId: string | null;
  createdAt: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface ContentCalendarProps {
  onArticleClick?: (articleId: string) => void;
}

const DAYS_OF_WEEK = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
const MONTHS = [
  "Januar", "Februar", "Mars", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Desember"
];

export function ContentCalendar({ onArticleClick }: ContentCalendarProps) {
  const [currentDate, setCurrentDate] = useState(new Date());

  const { data: articles = [] } = useQuery<Article[]>({
    queryKey: ["articles"],
    queryFn: () => fetch("/api/articles").then(r => r.json()),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => fetch("/api/categories").then(r => r.json()),
  });

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return null;
    const category = categories.find(c => c.id === categoryId);
    return category?.name || null;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "published": return "bg-green-100 text-green-800 border-green-200";
      case "scheduled": return "bg-amber-100 text-amber-800 border-amber-200";
      case "draft": return "bg-stone-100 text-stone-800 border-stone-200";
      case "in_review": return "bg-yellow-100 text-yellow-800 border-yellow-200";
      case "archived": return "bg-red-100 text-red-800 border-red-200";
      default: return "bg-stone-100 text-stone-800 border-stone-200";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "published": return "Publisert";
      case "scheduled": return "Planlagt";
      case "draft": return "Utkast";
      case "in_review": return "Til gjennomgang";
      case "archived": return "Arkivert";
      default: return status;
    }
  };

  const calendarData = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    let startDay = firstDay.getDay() - 1;
    if (startDay < 0) startDay = 6;
    
    const daysInMonth = lastDay.getDate();
    const weeks: { date: Date | null; articles: Article[] }[][] = [];
    let currentWeek: { date: Date | null; articles: Article[] }[] = [];
    
    for (let i = 0; i < startDay; i++) {
      currentWeek.push({ date: null, articles: [] });
    }
    
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month, day);
      const dateStr = date.toISOString().split("T")[0];
      
      const dayArticles = articles.filter(article => {
        if (!["published", "scheduled", "draft", "in_review"].includes(article.status)) return false;
        const publishedDate = article.publishedAt ? article.publishedAt.split("T")[0] : null;
        const scheduledDate = article.scheduledAt ? article.scheduledAt.split("T")[0] : null;
        const createdDate = article.createdAt ? article.createdAt.split("T")[0] : null;
        
        if (article.status === "draft" || article.status === "in_review") {
          return scheduledDate === dateStr || createdDate === dateStr;
        }
        return publishedDate === dateStr || scheduledDate === dateStr;
      });
      
      currentWeek.push({ date, articles: dayArticles });
      
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    }
    
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) {
        currentWeek.push({ date: null, articles: [] });
      }
      weeks.push(currentWeek);
    }
    
    return weeks;
  }, [currentDate, articles]);

  const goToPreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  const isToday = (date: Date | null) => {
    if (!date) return false;
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Innholdskalender</h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={goToToday}>
            I dag
          </Button>
          <Button variant="outline" size="icon" onClick={goToPreviousMonth}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-lg font-medium text-[#1C1C1C] min-w-[180px] text-center">
            {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
          </span>
          <Button variant="outline" size="icon" onClick={goToNextMonth}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden">
        <div className="grid grid-cols-7 border-b border-stone-200">
          {DAYS_OF_WEEK.map((day) => (
            <div
              key={day}
              className="p-3 text-center text-sm font-medium text-stone-600 bg-stone-50"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="divide-y divide-stone-100">
          {calendarData.map((week, weekIndex) => (
            <div key={weekIndex} className="grid grid-cols-7 divide-x divide-stone-100">
              {week.map((day, dayIndex) => (
                <div
                  key={dayIndex}
                  className={`min-h-[120px] p-2 ${
                    day.date ? "bg-white" : "bg-stone-50"
                  } ${isToday(day.date) ? "bg-stone-50" : ""}`}
                >
                  {day.date && (
                    <>
                      <div className={`text-sm font-medium mb-2 ${
                        isToday(day.date) ? "text-[#D4AF37]" : "text-stone-600"
                      }`}>
                        {day.date.getDate()}
                      </div>
                      <div className="space-y-1">
                        <TooltipProvider>
                          {day.articles.slice(0, 3).map((article) => (
                            <Tooltip key={article.id}>
                              <TooltipTrigger asChild>
                                <button
                                  onClick={() => onArticleClick?.(article.id)}
                                  className={`w-full text-left text-xs p-1.5 rounded border truncate cursor-pointer hover:opacity-80 transition-opacity ${getStatusColor(article.status)} ${article.status === "draft" ? "border-dashed" : ""} ${article.status === "in_review" ? "ring-1 ring-yellow-400" : ""}`}
                                  data-testid={`calendar-article-${article.id}`}
                                >
                                  <span className="truncate block">{article.title}</span>
                                </button>
                              </TooltipTrigger>
                              <TooltipContent side="right" className="max-w-xs">
                                <div className="space-y-2">
                                  <p className="font-medium">{article.title}</p>
                                  <div className="flex items-center gap-2 text-xs">
                                    <Badge variant="outline" className={getStatusColor(article.status)}>
                                      {getStatusLabel(article.status)}
                                    </Badge>
                                    {getCategoryName(article.categoryId) && (
                                      <span className="text-stone-500">
                                        {getCategoryName(article.categoryId)}
                                      </span>
                                    )}
                                  </div>
                                  {article.scheduledAt && (
                                    <div className="flex items-center gap-1 text-xs text-stone-500">
                                      <Clock className="h-3 w-3" />
                                      Planlagt: {new Date(article.scheduledAt).toLocaleString("nb-NO")}
                                    </div>
                                  )}
                                  {article.publishedAt && (
                                    <div className="flex items-center gap-1 text-xs text-stone-500">
                                      <Eye className="h-3 w-3" />
                                      Publisert: {new Date(article.publishedAt).toLocaleString("nb-NO")}
                                    </div>
                                  )}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          ))}
                          {day.articles.length > 3 && (
                            <div className="text-xs text-stone-500 pl-1">
                              +{day.articles.length - 3} til
                            </div>
                          )}
                        </TooltipProvider>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-green-100 border border-green-200" />
          <span className="text-stone-600">Publisert</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-amber-100 border border-amber-200" />
          <span className="text-stone-600">Planlagt</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-stone-100 border border-stone-200 border-dashed" />
          <span className="text-stone-600">Utkast</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-yellow-100 border border-yellow-200 ring-1 ring-yellow-400" />
          <span className="text-stone-600">Til gjennomgang</span>
        </div>
      </div>
    </motion.div>
  );
}
