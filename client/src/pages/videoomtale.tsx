import { useState, useRef, useCallback, type ChangeEvent, type DragEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Upload, X, FileVideo, CheckCircle, Video, Lightbulb, Camera, Music, Gift, Phone, Clock } from "lucide-react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";

interface UploadFile {
  file: File;
  id: string;
  progress: number;
  url: string | null;
  previewUrl: string;
}

interface PublicVideoReview {
  id: string;
  firstName: string;
  videoUrl: string;
  thumbnailUrl: string | null;
}

const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

function VideoSubmissionForm() {
  const [step, setStep] = useState<"form" | "thanks">("form");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthdate, setBirthdate] = useState("");
  const [email, setEmail] = useState("");
  const [socialMediaLink, setSocialMediaLink] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [interviewInterest, setInterviewInterest] = useState(false);
  const [interviewPhone, setInterviewPhone] = useState("");
  const [interviewPreferredTime, setInterviewPreferredTime] = useState("");
  const [videoFile, setVideoFile] = useState<UploadFile | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleVideoSelect = useCallback((files: FileList | File[]) => {
    const file = Array.from(files).find(f => ACCEPTED_VIDEO_TYPES.includes(f.type));
    if (!file) {
      setError("Kun .mp4 og .mov filer er tillatt");
      return;
    }
    if (file.size > MAX_VIDEO_SIZE) {
      setError("Filen er for stor (maks 100MB)");
      return;
    }
    setError(null);
    setVideoFile({
      file,
      id: Math.random().toString(36).slice(2),
      progress: 0,
      url: null,
      previewUrl: URL.createObjectURL(file),
    });
  }, []);

  const removeVideo = () => {
    if (videoFile) {
      URL.revokeObjectURL(videoFile.previewUrl);
      setVideoFile(null);
    }
  };

  const handleDrop = (e: DragEvent) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files) handleVideoSelect(e.dataTransfer.files); };
  const handleDragOver = (e: DragEvent) => { e.preventDefault(); setDragOver(true); };
  const handleDragLeave = (e: DragEvent) => { e.preventDefault(); setDragOver(false); };

  const uploadVideo = async (uf: UploadFile): Promise<string> => {
    const meta = await fetch("/api/reviews/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: uf.file.name, size: uf.file.size, contentType: uf.file.type }),
    });
    if (!meta.ok) throw new Error("Kunne ikke starte opplasting");
    const { uploadURL, url } = await meta.json();
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadURL);
      xhr.setRequestHeader("Content-Type", uf.file.type);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const pct = Math.round((e.loaded / e.total) * 100);
          setVideoFile(prev => prev ? { ...prev, progress: pct } : null);
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setVideoFile(prev => prev ? { ...prev, progress: 100, url } : null);
          resolve();
        } else reject(new Error("Opplasting feilet"));
      };
      xhr.onerror = () => reject(new Error("Opplasting feilet"));
      xhr.send(uf.file);
    });
    return url;
  };

  const handleSubmit = async () => {
    if (!firstName.trim() || !lastName.trim() || !phone.trim() || !email.trim() || !videoFile || !termsAccepted || !ageConfirmed) return;
    setSubmitting(true);
    setError(null);
    try {
      let videoUrl = videoFile.url;
      if (!videoUrl) {
        videoUrl = await uploadVideo(videoFile);
      }
      const res = await fetch("/api/video-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          birthdate: birthdate.trim() || undefined,
          socialMediaLink: socialMediaLink.trim() || undefined,
          videoUrl,
          termsAccepted,
          ageConfirmed,
          interviewInterest,
          interviewPhone: interviewPhone.trim() || undefined,
          interviewPreferredTime: interviewPreferredTime.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("Kunne ikke sende videoanmeldelse");
      setStep("thanks");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Noe gikk galt");
    } finally {
      setSubmitting(false);
    }
  };

  if (step === "thanks") {
    return (
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 text-center max-w-lg mx-auto" data-testid="video-thanks">
        <CheckCircle size={48} className="text-[#D4AF37] mx-auto mb-4" />
        <h3 className="text-xl font-serif text-white mb-2">Takk for din videoanmeldelse!</h3>
        <p className="text-stone-400 mb-4">Vi gjennomgår videoen din og sender deg et gavekort på <strong className="text-[#D4AF37]">500 kr</strong> på e-post hvis den godkjennes.</p>
        <p className="text-stone-500 text-sm">Gavekortet kan brukes på hele varesortimentet hos Vita Pura og Virena.</p>
      </motion.div>
    );
  }

  const isValid = firstName.trim() && lastName.trim() && phone.trim() && email.trim() && videoFile && termsAccepted && ageConfirmed;

  return (
    <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto" data-testid="video-form">
      <h3 className="text-xl font-serif text-white mb-2 text-center">Last opp din video</h3>
      <p className="text-stone-400 text-center mb-6 text-sm">Fyll ut skjemaet og last opp videoen din</p>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm text-stone-400 mb-1">Fornavn *</label>
            <input type="text" value={firstName} onChange={(e: ChangeEvent<HTMLInputElement>) => setFirstName(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Fornavn" data-testid="input-video-firstname" />
          </div>
          <div>
            <label className="block text-sm text-stone-400 mb-1">Etternavn *</label>
            <input type="text" value={lastName} onChange={(e: ChangeEvent<HTMLInputElement>) => setLastName(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Etternavn" data-testid="input-video-lastname" />
          </div>
        </div>

        <div>
          <label className="block text-sm text-stone-400 mb-1">Mobilnummer *</label>
          <input type="tel" value={phone} onChange={(e: ChangeEvent<HTMLInputElement>) => setPhone(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="+47 000 00 000" data-testid="input-video-phone" />
        </div>

        <div>
          <label className="block text-sm text-stone-400 mb-1">Fødselsdato</label>
          <input type="date" value={birthdate} onChange={(e: ChangeEvent<HTMLInputElement>) => setBirthdate(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" data-testid="input-video-birthdate" />
        </div>

        <div>
          <label className="block text-sm text-stone-400 mb-1">E-postadresse *</label>
          <input type="email" value={email} onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="din@epost.no" data-testid="input-video-email" />
        </div>

        <div>
          <label className="block text-sm text-stone-400 mb-1">Link til sosiale medier (valgfritt)</label>
          <input type="url" value={socialMediaLink} onChange={(e: ChangeEvent<HTMLInputElement>) => setSocialMediaLink(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="https://www.instagram.com/dittbrukernavn/" data-testid="input-video-social" />
        </div>

        <div>
          <label className="block text-sm text-stone-400 mb-2">Last opp video *</label>
          {!videoFile ? (
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${dragOver ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-700 hover:border-stone-500"}`}
              data-testid="video-dropzone"
            >
              <Upload size={32} className="mx-auto text-stone-500 mb-2" />
              <p className="text-stone-400 text-sm mb-1">Dra og slipp videofilen hit, eller klikk for å velge</p>
              <p className="text-stone-600 text-xs">.mp4 eller .mov, maks 100MB</p>
              <input ref={fileInputRef} type="file" accept=".mp4,.mov,video/mp4,video/quicktime" className="hidden" onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) handleVideoSelect(e.target.files); e.target.value = ""; }} data-testid="input-video-file" />
            </div>
          ) : (
            <div className="bg-stone-800 rounded-xl p-4 flex items-center gap-3">
              <FileVideo size={24} className="text-[#D4AF37] flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm truncate">{videoFile.file.name}</p>
                <p className="text-stone-500 text-xs">{(videoFile.file.size / (1024 * 1024)).toFixed(1)} MB</p>
                {videoFile.progress > 0 && videoFile.progress < 100 && (
                  <div className="mt-1 h-1.5 bg-stone-700 rounded-full overflow-hidden">
                    <div className="h-full bg-[#D4AF37] rounded-full transition-all" style={{ width: `${videoFile.progress}%` }} />
                  </div>
                )}
              </div>
              <button type="button" onClick={removeVideo} className="p-1 hover:bg-stone-700 rounded-full transition-colors" data-testid="button-remove-video">
                <X size={16} className="text-stone-400" />
              </button>
            </div>
          )}
        </div>

        <div className="space-y-3 pt-2">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} className="mt-1 w-4 h-4 rounded border-stone-600 bg-stone-800 text-[#D4AF37] focus:ring-[#D4AF37]" data-testid="checkbox-age" />
            <span className="text-stone-300 text-sm">
              Jeg er over 18 år, og har lest og godtatt{" "}
              <a href="/vilkar-produktomtaler" target="_blank" className="text-[#D4AF37] hover:underline">vilkår for produktomtale-video</a>.
            </span>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="mt-1 w-4 h-4 rounded border-stone-600 bg-stone-800 text-[#D4AF37] focus:ring-[#D4AF37]" data-testid="checkbox-terms" />
            <span className="text-stone-300 text-sm">
              Jeg godtar at mitt videomateriale kan brukes i markedsføring på nettsider, sosiale medier og annen kundekommunikasjon.
            </span>
          </label>
        </div>

        <div className="bg-stone-800/50 rounded-xl p-4 border border-stone-700 mt-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={interviewInterest} onChange={(e) => setInterviewInterest(e.target.checked)} className="mt-1 w-4 h-4 rounded border-stone-600 bg-stone-800 text-[#D4AF37] focus:ring-[#D4AF37]" data-testid="checkbox-interview-video" />
            <span className="text-stone-300 text-sm">Jeg er interessert i å bli intervjuet om min erfaring med Royal Tan</span>
          </label>
          {interviewInterest && (
            <div className="mt-3 space-y-3 pl-7">
              <div className="flex items-center gap-2">
                <Phone size={14} className="text-stone-500 flex-shrink-0" />
                <input type="tel" value={interviewPhone} onChange={(e: ChangeEvent<HTMLInputElement>) => setInterviewPhone(e.target.value)} className="flex-1 bg-stone-800 border border-stone-700 rounded-lg px-3 py-2 text-white text-sm placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Telefonnummer" data-testid="input-interview-phone-video" />
              </div>
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-stone-500 flex-shrink-0" />
                <input type="text" value={interviewPreferredTime} onChange={(e: ChangeEvent<HTMLInputElement>) => setInterviewPreferredTime(e.target.value)} className="flex-1 bg-stone-800 border border-stone-700 rounded-lg px-3 py-2 text-white text-sm placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Foretrukket tidspunkt" data-testid="input-interview-time-video" />
              </div>
            </div>
          )}
        </div>

        {error && <p className="text-red-400 text-sm" data-testid="video-error">{error}</p>}

        <button
          onClick={handleSubmit}
          disabled={submitting || !isValid}
          className="w-full px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all disabled:opacity-50 mt-4"
          data-testid="button-submit-video"
        >
          {submitting ? "Sender..." : "Send inn videoanmeldelse"}
        </button>
      </div>
    </div>
  );
}

const guidelines = [
  {
    icon: Video,
    title: "Dimensjon og filtype",
    description: "Videoen må være i story-dimensjon (9:16) og i filtypen .mov eller .mp4",
  },
  {
    icon: Lightbulb,
    title: "Lys og setting",
    description: "Film i flatterende lys med en nøytral bakgrunn uten forstyrrende elementer",
  },
  {
    icon: Camera,
    title: "Videokvalitet",
    description: "Bruk kun kameraappen på mobilen — andre apper gjør ofte kvaliteten dårligere",
  },
  {
    icon: Music,
    title: "Ingen musikk",
    description: "Lag videoen uten musikk da vi må forsikre oss om at musikkrettigheter opprettholdes",
  },
];

const suggestions = [
  "Hvilken hudtype du har",
  "Eventuelle hudproblemer",
  "Hvordan produktet har hjulpet",
  "Opplevelsen av produktet",
  "Gjerne vise resultat om det er aktuelt",
  "Tips og triks du ønsker å dele",
];

export default function VideoomtalePage() {
  const { data: approvedVideos = [] } = useQuery<PublicVideoReview[]>({
    queryKey: ["public-video-reviews"],
    queryFn: async () => {
      const res = await fetch("/api/video-reviews");
      return res.json();
    },
  });

  return (
    <div className="min-h-screen bg-[#1C1C1C] text-white">
      <SEOHead
        title="Video Produktomtale — Motta gavekort på 500 kr | Royal Tan"
        description="Del dine resultater og ærlige mening om Royal Tan i en kort video. Motta et gavekort på 500 kr som du kan bruke hos Vita Pura og Virena."
        canonicalPath="/videoomtale"
        keywords="videoomtale, videoanmeldelse, Royal Tan, gavekort, produktomtale video"
      />
      <Header />

      <section className="pt-32 pb-16 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/5 to-transparent" />
        <div className="container mx-auto px-4 max-w-7xl relative">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center">
            <h1 className="text-4xl md:text-5xl font-serif mb-4" data-testid="heading-videoomtale">
              Video <span className="text-[#D4AF37]">Produktomtale</span>
            </h1>
            <p className="text-stone-400 max-w-2xl mx-auto text-lg mb-2">
              Del dine resultater og ærlige mening om våre produkter
            </p>
            <p className="text-[#D4AF37] text-xl font-serif">
              Motta gave på kr 500,-!
            </p>
          </motion.div>
        </div>
      </section>

      <section className="pb-16">
        <div className="container mx-auto px-4 max-w-4xl">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 text-center mb-12" data-testid="section-intro">
            <h2 className="text-2xl font-serif text-white mb-4">Del din erfaring</h2>
            <p className="text-[#D4AF37] text-lg mb-4">Hjelp andre å finne riktig hudpleie</p>
            <p className="text-stone-400 leading-relaxed max-w-2xl mx-auto">
              Din erfaring kan hjelpe andre å finne sin nye hudpleiefavoritt! Lag en kort video og last opp til oss, og du vil motta et gavekort på kr 500,- som du kan benytte på hele vårt varesortiment!
            </p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-12" data-testid="section-content">
            <h2 className="text-2xl font-serif text-white mb-4 text-center">Hva skal videoen inneholde?</h2>
            <p className="text-stone-400 text-center mb-6">Gi din ærlige mening! Vi vil høre fra akkurat deg! Lag en kort video og fortell hva du syns. Vis frem produktet og gjerne påføring av produktet.</p>
            <div className="bg-stone-900/50 rounded-2xl p-6 border border-stone-800">
              <p className="text-stone-300 font-medium mb-3">Forslag til hva du kan fortelle om:</p>
              <ul className="space-y-2">
                {suggestions.map((item, i) => (
                  <li key={i} className="flex items-center gap-2 text-stone-400">
                    <span className="w-1.5 h-1.5 bg-[#D4AF37] rounded-full flex-shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-12">
            {guidelines.map((g, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} className="bg-stone-900/50 rounded-xl p-6 border border-stone-800" data-testid={`guideline-card-${i}`}>
                <g.icon size={28} className="text-[#D4AF37] mb-3" />
                <h3 className="text-white font-medium mb-2">{g.title}</h3>
                <p className="text-stone-400 text-sm">{g.description}</p>
              </motion.div>
            ))}
          </div>

          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-12">
            <div className="bg-stone-900/50 rounded-xl p-6 border border-stone-800 border-l-4 border-l-[#D4AF37]">
              <Gift size={24} className="text-[#D4AF37] mb-2" />
              <h3 className="text-white font-medium mb-2">Gavekort på kr 500,-</h3>
              <p className="text-stone-400 text-sm">Hvis vi godkjenner din video, vil du motta en epost med gavekort på kr 500,- som du kan bruke på hele varesortimentet hos Vita Pura og Virena.</p>
            </div>
            <div className="bg-stone-900/50 rounded-xl p-6 border border-stone-800 border-l-4 border-l-[#D4AF37]">
              <Video size={24} className="text-[#D4AF37] mb-2" />
              <h3 className="text-white font-medium mb-2">Hva brukes videoene til?</h3>
              <p className="text-stone-400 text-sm">Produktomtalevideoene vil kunne vises på våre nettsider og sosiale medier, samt brukes til markedsføring. Videoene hjelper kunder å finne riktige hudpleieprodukter.</p>
            </div>
          </motion.div>

          <div className="bg-stone-800/30 rounded-xl p-4 border border-stone-700 text-center mb-12">
            <p className="text-stone-300 text-sm">
              Om du har flere videoer du ønsker å lage, kan du absolutt lage flere. Du vil få et gavekort på <strong className="text-[#D4AF37]">500 kr</strong> per godkjente video.
            </p>
          </div>

          <VideoSubmissionForm />
        </div>
      </section>

      {approvedVideos.length > 0 && (
        <section className="py-16 bg-stone-900/30">
          <div className="container mx-auto px-4 max-w-7xl">
            <h2 className="text-2xl font-serif text-white mb-2 text-center" data-testid="heading-approved-videos">Våre kunders resultater og vurderinger</h2>
            <p className="text-stone-400 text-center mb-8">Se hva andre kunder synes om Royal Tan</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {approvedVideos.map((v) => (
                <div key={v.id} className="bg-stone-900/50 rounded-xl overflow-hidden border border-stone-800" data-testid={`approved-video-${v.id}`}>
                  <div className="aspect-[9/16] bg-stone-800">
                    <video
                      src={v.videoUrl}
                      poster={v.thumbnailUrl || undefined}
                      controls
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4">
                    <p className="text-white font-medium">{v.firstName}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <Footer />
    </div>
  );
}
