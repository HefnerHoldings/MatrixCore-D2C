import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Edit, Trash2, Tag, ChevronRight } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  content: string | null;
  parentId: string | null;
  sortOrder: number | null;
  showInNav: boolean | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  template: string | null;
}

export function CategoriesTab() {
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategorySlug, setNewCategorySlug] = useState("");
  const [newCategoryParentId, setNewCategoryParentId] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const createCategoryMutation = useMutation({
    mutationFn: (category: { name: string; slug: string; parentId?: string | null }) =>
      apiRequest("/api/categories", {
        method: "POST",
        body: JSON.stringify(category),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      setNewCategoryName("");
      setNewCategorySlug("");
      setNewCategoryParentId(null);
      toast({ title: "Kategori opprettet" });
    },
    onError: (error: Error) => {
      toast({ title: "Feil", description: error.message, variant: "destructive" });
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<{ name: string; slug: string; parentId: string | null; sortOrder: number; showInNav: boolean; metaTitle: string | null; metaDescription: string | null; ogImage: string | null; content: string | null; template: string }> }) =>
      apiRequest(`/api/categories/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      setEditingCategory(null);
      toast({ title: "Kategori oppdatert" });
    },
    onError: (error: Error) => {
      toast({ title: "Feil", description: error.message, variant: "destructive" });
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast({ title: "Kategori slettet" });
    },
    onError: (error: Error) => {
      toast({ title: "Feil", description: error.message, variant: "destructive" });
    },
  });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Kategorier</h2>
      
      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white border border-stone-200 p-6">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            {editingCategory ? t("categoriesTab:redigerKategori") : "Ny kategori"}
          </h3>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Navn</label>
              <Input
                value={editingCategory ? editingCategory.name : newCategoryName}
                onChange={(e) => {
                  if (editingCategory) {
                    setEditingCategory({ ...editingCategory, name: e.target.value });
                  } else {
                    setNewCategoryName(e.target.value);
                    setNewCategorySlug(e.target.value.toLowerCase().replace(/\s+/g, "-t("categoriesTab:replaceAZ09Aeoeaa")t("categoriesTab:replaceAeG")aet("categoriesTab:replaceOeG")ot("categoriesTab:replaceAaG")a"));
                  }
                }}
                placeholder="f.eks. Hudpleie"
                data-testid="input-category-name"
              />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Slug (URL)</label>
              <Input
                value={editingCategory ? editingCategory.slug : newCategorySlug}
                onChange={(e) => {
                  if (editingCategory) {
                    setEditingCategory({ ...editingCategory, slug: e.target.value });
                  } else {
                    setNewCategorySlug(e.target.value);
                  }
                }}
                placeholder="f.eks. hudpleie"
                data-testid="input-category-slug"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Hovedkategori (valgfritt)</label>
              <select
                value={(editingCategory ? editingCategory.parentId : newCategoryParentId) || ""}
                onChange={(e) => {
                  const value = e.target.value || null;
                  if (editingCategory) {
                    setEditingCategory({ ...editingCategory, parentId: value });
                  } else {
                    setNewCategoryParentId(value);
                  }
                }}
                className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                data-testid="select-category-parent"
              >
                <option value="">{t("categoriesTab:ingenToppnivaa")}</option>
                {categories?.filter(c => !editingCategory || c.id !== editingCategory.id).map(c => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? "— " : ""}{c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={editingCategory ? (editingCategory.showInNav ?? true) : true}
                  onChange={(e) => {
                    if (editingCategory) {
                      setEditingCategory({ ...editingCategory, showInNav: e.target.checked });
                    }
                  }}
                  disabled={!editingCategory}
                  className="rounded border-stone-300"
                  data-testid="checkbox-show-in-nav"
                />
                Vis i navigasjon
              </label>
            </div>

            {editingCategory && (
              <>
                <div className="border-t border-stone-200 pt-4 mt-4">
                  <h4 className="font-medium text-stone-700 mb-3">{t("categoriesTab:sEOInnstillinger")}</h4>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-1">SEO-tittel</label>
                      <Input
                        value={editingCategory.metaTitle || ""}
                        onChange={(e) => setEditingCategory({ ...editingCategory, metaTitle: e.target.value })}
                        placeholder={t("categoriesTab:tilpassetTittelForSoekemotorer")}
                        data-testid="input-category-meta-title"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-1">Meta-beskrivelse</label>
                      <Textarea
                        value={editingCategory.metaDescription || ""}
                        onChange={(e) => setEditingCategory({ ...editingCategory, metaDescription: e.target.value })}
                        placeholder={t("categoriesTab:beskrivelseForSoekemotorer150160")}
                        className="h-20"
                        data-testid="input-category-meta-description"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-1">OG-bilde URL</label>
                      <Input
                        value={editingCategory.ogImage || ""}
                        onChange={(e) => setEditingCategory({ ...editingCategory, ogImage: e.target.value })}
                        placeholder="https://..."
                        data-testid="input-category-og-image"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-4 mt-4">
                  <h4 className="font-medium text-stone-700 mb-3">Mal og utseende</h4>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-1">Kategori-mal</label>
                    <select
                      value={editingCategory.template || "default"}
                      onChange={(e) => setEditingCategory({ ...editingCategory, template: e.target.value })}
                      className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                      data-testid="select-category-template"
                    >
                      <option value="default">Standard (rutenett)</option>
                      <option value="list">Listevisning</option>
                      <option value="magazine">Magasin-stil</option>
                      <option value="cards">Kort-layout</option>
                    </select>
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-4 mt-4">
                  <h4 className="font-medium text-stone-700 mb-3">Kategori-innhold</h4>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-1">Innledning/beskrivelse (HTML)</label>
                    <Textarea
                      value={editingCategory.content || ""}
                      onChange={(e) => setEditingCategory({ ...editingCategory, content: e.target.value })}
                      placeholder={t("categoriesTab:pUtfyllendeBeskrivelseAvKategorien")}
                      className="h-32 font-mono text-xs"
                      data-testid="input-category-content"
                    />
                  </div>
                </div>
              </>
            )}
            
            <div className="flex gap-2">
              {editingCategory ? (
                <>
                  <Button
                    onClick={() => updateCategoryMutation.mutate({
                      id: editingCategory.id,
                      data: {
                        name: editingCategory.name,
                        slug: editingCategory.slug,
                        parentId: editingCategory.parentId,
                        showInNav: editingCategory.showInNav ?? true,
                        metaTitle: editingCategory.metaTitle || null,
                        metaDescription: editingCategory.metaDescription || null,
                        ogImage: editingCategory.ogImage || null,
                        content: editingCategory.content || null,
                        template: editingCategory.template || "default"
                      }
                    })}
                    disabled={!editingCategory.name.trim() || !editingCategory.slug.trim()}
                    className="flex-1 bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                    data-testid="button-update-category"
                  >
                    {t("categoriesTab:lagreEndringer")}
                  </Button>
                  <Button
                    onClick={() => setEditingCategory(null)}
                    variant="outline"
                    data-testid="button-cancel-edit-category"
                  >
                    {t("categoriesTab:avbryt")}
                  </Button>
                </>
              ) : (
                <Button
                  onClick={() => createCategoryMutation.mutate({ 
                    name: newCategoryName, 
                    slug: newCategorySlug,
                    parentId: newCategoryParentId 
                  })}
                  disabled={!newCategoryName.trim() || !newCategorySlug.trim()}
                  className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3"
                  data-testid="button-create-category"
                >
                  <Plus size={18} />
                  {t("categoriesTab:opprettKategori")}
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border border-stone-200 p-6">
          <h3 className="font-medium text-[#1C1C1C] mb-4">Kategorihierarki</h3>
          
          {categories && categories.length > 0 ? (
            <div className="space-y-2">
              {(() => {
                const topLevel = categories.filter(c => !c.parentId);
                const getChildren = (parentId: string) => categories.filter(c => c.parentId === parentId);
                
                const renderCategory = (category: Category, depth: number = 0) => (
                  <div key={category.id}>
                    <div 
                      className={`flex items-center justify-between p-3 bg-stone-50 rounded-none ${depth > 0 ? 'ml-6 border-l-2 border-[#D4AF37]/30' : ''}`}
                    >
                      <div className="flex items-center gap-2">
                        {depth > 0 && <ChevronRight size={14} className="text-stone-500" />}
                        <div>
                          <p className="font-medium text-[#1C1C1C] flex items-center gap-2">
                            {category.name}
                            {getChildren(category.id).length > 0 && (
                              <span className="text-xs bg-[#D4AF37]/20 text-[#D4AF37] px-1.5 py-0.5 rounded">
                                {getChildren(category.id).length} under
                              </span>
                            )}
                          </p>
                          <p className="text-sm text-stone-500">/{category.slug}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setEditingCategory(category)}
                          className="text-stone-500 hover:text-[#D4AF37] p-1"
                          data-testid={`button-edit-category-${category.id}`}
                        >
                          <Edit size={14} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(t("categoriesTab:erDuSikkerPaaAt"))) {
                              deleteCategoryMutation.mutate(category.id);
                            }
                          }}
                          className="text-stone-500 hover:text-stone-500 p-1"
                          data-testid={`button-delete-category-${category.id}`}
                        >
                          <Trash2 size={14} />
                        </button>
                        <a 
                          href={`/${category.slug}`}
                          target="_blank"
                          className="text-[#D4AF37] hover:underline text-sm"
                          data-testid={`link-view-category-${category.id}`}
                        >
                          Se →
                        </a>
                      </div>
                    </div>
                    {getChildren(category.id).map(child => renderCategory(child, depth + 1))}
                  </div>
                );
                
                return topLevel.map(cat => renderCategory(cat));
              })()}
            </div>
          ) : (
            <p className="text-stone-500">{t("categoriesTab:ingenKategorierOpprettetEnnaa")}</p>
          )}
        </div>
      </div>
    </motion.div>
  );
}
