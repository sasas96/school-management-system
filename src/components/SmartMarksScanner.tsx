
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  AlertCircle,
  Download,
  FileText,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import {
  createMarkListTemplate,
  deleteMarkListTemplate,
  getMarkListTemplates,
  getTemplateFileUrl,
  type MarkListTemplate,
} from '@/services/markListTemplates';
import type {
  Student,
  ClassRoom,
  AssessmentRecord,
  DiagnosticTestRecord,
  IntegratedActivityRecord,
  OfficialAssessment,
  Term,
} from '@/types';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

type ColumnSource =
  | OfficialAssessment
  | 'Diagnostic Test'
  | 'Integrated Activities';

interface FillColumn {
  id: string;
  label: string;
  source: ColumnSource;
  x: number;
  maxScore: number;
}

interface Props {
  onClose: () => void;
  students: Student[];
  classes: ClassRoom[];
  onClassChange: (classId: string) => void;
  assessments: AssessmentRecord[];
  diagnosticTests: DiagnosticTestRecord[];
  integratedActivities: IntegratedActivityRecord[];
  classId: string;
  academicYear: string;
  term: Term;
}

const MAX_SIZE = 20 * 1024 * 1024;

const DEFAULT_COLUMNS: FillColumn[] = [
  {
    id: 'column-1',
    label: 'Quiz 1',
    source: 'Quiz 1',
    x: 72,
    maxScore: 10,
  },
];

const cleanNumber = (value: number) =>
  Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));

export default function SmartMarksScanner({
  onClose,
  students: allStudents,
  classes,
  onClassChange,
  assessments,
  diagnosticTests,
  integratedActivities,
  classId,
  academicYear,
  term,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileKind, setFileKind] = useState<'pdf' | 'image' | null>(null);
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null);
  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<MarkListTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templatesLoading, setTemplatesLoading] = useState(false);

  const [rowStart, setRowStart] = useState(30);
  const [rowHeight, setRowHeight] = useState(3);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [fontSize, setFontSize] = useState(11);
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10)
  );

  const [columns, setColumns] = useState<FillColumn[]>(DEFAULT_COLUMNS);
  const [calibrationMode, setCalibrationMode] = useState<'rowStart' | 'rowSpacing' | 'column' | null>(null);
  const [calibrationColumnId, setCalibrationColumnId] = useState(DEFAULT_COLUMNS[0].id);
  const [firstSpacingPoint, setFirstSpacingPoint] = useState<number | null>(null);

  // Only students belonging to the selected class are eligible for this export.
  // Keep the app's explicit display order; use stable name/ID fallbacks only when absent.
  const students = useMemo(() => allStudents
    .filter((student) => student.classId === classId)
    .slice()
    .sort((a, b) => {
      // Preserve the app's current student order when displayOrder is absent.
      if (a.displayOrder === undefined || b.displayOrder === undefined) return 0;
      return a.displayOrder - b.displayOrder;
    }), [allStudents, classId]);

  const loadTemplates = async () => {
    setTemplatesLoading(true);
    try {
      const saved = await getMarkListTemplates();
      setTemplates(saved);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'تعذر تحميل القوالب المحفوظة.'
      );
    } finally {
      setTemplatesLoading(false);
    }
  };

  useEffect(() => {
    void loadTemplates();
  }, []);

  const saveCurrentTemplate = async () => {
    if (!file) {
      setError('رفع الوثيقة أولاً قبل حفظها كقالب.');
      return;
    }
    if (!templateName.trim()) {
      setError('دخل اسم القالب أولاً.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const saved = await createMarkListTemplate(templateName, file, {
        rowStart,
        rowHeight,
        rowsPerPage,
        fontSize,
        columns,
        selectedDate,
        classId,
        academicYear,
      });
      setTemplates((current) => [saved, ...current]);
      setSelectedTemplateId(saved.id);
      setTemplateName('');
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'تعذر حفظ القالب.'
      );
    } finally {
      setBusy(false);
    }
  };

  const applySavedTemplate = async () => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) {
      setError('اختار قالباً محفوظاً أولاً.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const url = await getTemplateFileUrl(template.storage_path);
      const response = await fetch(url);
      if (!response.ok) throw new Error('تعذر تحميل ملف القالب.');
      const blob = await response.blob();
      const extension = template.storage_path.split('.').pop()?.toLowerCase();
      const mimeType =
        extension === 'png'
          ? 'image/png'
          : extension === 'jpg' || extension === 'jpeg'
            ? 'image/jpeg'
            : 'application/pdf';
      const restoredFile = new File(
        [blob],
        `${template.name}.${extension || 'pdf'}`,
        { type: mimeType }
      );

      const config = template.template_config ?? {};
      if (typeof config.rowStart === 'number') setRowStart(config.rowStart);
      if (typeof config.rowHeight === 'number') setRowHeight(config.rowHeight);
      if (typeof config.rowsPerPage === 'number') setRowsPerPage(config.rowsPerPage);
      if (typeof config.fontSize === 'number') setFontSize(config.fontSize);
      if (typeof config.selectedDate === 'string') setSelectedDate(config.selectedDate);
      if (Array.isArray(config.columns)) setColumns(config.columns as FillColumn[]);

      await handleFile(restoredFile);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'تعذر فتح القالب المحفوظ.'
      );
    } finally {
      setBusy(false);
    }
  };

  const removeSavedTemplate = async () => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    if (!window.confirm(`واش متأكد بغيتي تحذف القالب "${template.name}"؟`)) return;

    setBusy(true);
    setError('');
    try {
      await deleteMarkListTemplate(template);
      setTemplates((current) => current.filter((item) => item.id !== template.id));
      setSelectedTemplateId('');
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'تعذر حذف القالب.'
      );
    } finally {
      setBusy(false);
    }
  };

  const marksByStudent = useMemo(() => {
    const result = new Map<string, Record<string, number>>();

    for (const student of students) {
      const marks: Record<string, number> = {};

      for (const column of columns) {
        if (column.source === 'Integrated Activities') {
          const record = integratedActivities.find((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term &&
            item.date === selectedDate
          );

          if (record) marks[column.id] = record.total;
        } else if (column.source === 'Diagnostic Test') {
          const record = diagnosticTests.find((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term
          );

          if (record) marks[column.id] = record.score;
        } else {
          const record = assessments.find((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term &&
            item.name === column.source
          );

          if (record) marks[column.id] = record.score;
        }
      }

      result.set(student.id, marks);
    }

    return result;
  }, [
    students,
    columns,
    assessments,
    diagnosticTests,
    integratedActivities,
    classId,
    academicYear,
    term,
    selectedDate,
  ]);

  // Validate source records before allowing an export.
  // Missing marks remain blank by design; duplicates and invalid values are blocked.
  const validationIssues = useMemo(() => {
    const issues: string[] = [];
    const studentIds = new Set<string>();

    for (const student of students) {
      if (studentIds.has(student.id)) {
        issues.push(`معرّف التلميذ مكرر: ${student.name}`);
      }
      studentIds.add(student.id);
    }

    if (!classId) issues.push('ما تحدد حتى قسم.');
    if (students.length === 0) issues.push('القسم المختار ما فيه حتى تلميذ.');
    if (!academicYear) issues.push('السنة الدراسية ديال القسم غير محددة.');
    if (columns.length === 0) issues.push('خاصك تختار عمود نقطة واحد على الأقل.');
    if (!Number.isInteger(rowsPerPage) || rowsPerPage < 1 || rowsPerPage > 100) {
      issues.push('عدد التلاميذ في الصفحة خاصو يكون بين 1 و100.');
    }
    if (!Number.isFinite(rowStart) || rowStart < 0 || rowStart > 100) {
      issues.push('موضع أول سطر غير صالح.');
    }
    if (!Number.isFinite(rowHeight) || rowHeight <= 0) {
      issues.push('المسافة بين الأسطر خاصها تكون أكبر من صفر.');
    }

    const columnIds = new Set<string>();
    for (const column of columns) {
      if (columnIds.has(column.id)) issues.push(`معرّف العمود مكرر: ${column.label}`);
      columnIds.add(column.id);
      if (!column.label.trim()) issues.push('كاين عمود بلا اسم.');
      if (!Number.isFinite(column.x) || column.x < 0 || column.x > 100) {
        issues.push(`الموضع الأفقي غير صالح فالعمود: ${column.label}`);
      }
      if (!Number.isFinite(column.maxScore) || column.maxScore <= 0) {
        issues.push(`النقطة القصوى غير صالحة فالعمود: ${column.label}`);
      }

      for (const student of students) {
        let matchingRecords: Array<{ score: number; date?: string }> = [];

        if (column.source === 'Integrated Activities') {
          matchingRecords = integratedActivities.filter((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term &&
            item.date === selectedDate
          ).map((item) => ({ score: item.total, date: item.date }));
        } else if (column.source === 'Diagnostic Test') {
          matchingRecords = diagnosticTests.filter((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term
          ).map((item) => ({ score: item.score, date: item.date }));
        } else {
          matchingRecords = assessments.filter((item) =>
            item.studentId === student.id &&
            item.classId === classId &&
            item.academicYear === academicYear &&
            item.term === term &&
            item.name === column.source
          ).map((item) => ({ score: item.score, date: item.date }));
        }

        if (matchingRecords.length > 1) {
          issues.push(`سجلات مكررة: ${student.name} — ${column.label}`);
          continue;
        }

        const record = matchingRecords[0];
        if (!record) continue; // Missing marks are intentionally left blank.

        if (!Number.isFinite(record.score)) {
          issues.push(`نقطة غير رقمية: ${student.name} — ${column.label}`);
        } else if (record.score < 0 || record.score > column.maxScore) {
          issues.push(
            `نقطة خارج المجال (0–${column.maxScore}): ${student.name} — ${column.label} (${record.score})`
          );
        }
      }
    }

    return [...new Set(issues)];
  }, [
    students,
    columns,
    assessments,
    diagnosticTests,
    integratedActivities,
    classId,
    academicYear,
    term,
    selectedDate,
    rowsPerPage,
    rowStart,
    rowHeight,
  ]);

  const validateBeforeExport = () => {
    if (validationIssues.length > 0) {
      setError(
        `ما يمكنش نصدر اللائحة حتى تصلح ${validationIssues.length} مشكل. أول مشكل: ${validationIssues[0]}`
      );
      return false;
    }
    setError('');
    return true;
  };

  const addColumn = () => {
    const id = `column-${Date.now()}`;

    setColumns((current) => [
      ...current,
      {
        id,
        label: 'Quiz 2',
        source: 'Quiz 2',
        x: Math.min(90, 72 + current.length * 5),
        maxScore: 10,
      },
    ]);
  };

  const updateColumn = (id: string, patch: Partial<FillColumn>) => {
    setColumns((current) =>
      current.map((column) =>
        column.id === id ? { ...column, ...patch } : column
      )
    );
  };

  const removeColumn = (id: string) => {
    setColumns((current) => current.filter((column) => column.id !== id));
  };

  const getMark = (studentIndex: number, columnId: string) => {
    const student = students[studentIndex];
    if (!student) return undefined;
    return marksByStudent.get(student.id)?.[columnId];
  };

  const drawOverlay = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    pageIndex: number
  ) => {
    const firstStudentIndex = pageIndex * rowsPerPage;

    context.save();
    context.fillStyle = '#111827';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `bold ${fontSize * (width / 1000)}px Arial`;

    for (let row = 0; row < rowsPerPage; row += 1) {
      const studentIndex = firstStudentIndex + row;
      if (studentIndex >= students.length) break;

      const y = ((rowStart + row * rowHeight) / 100) * height;

      for (const column of columns) {
        const mark = getMark(studentIndex, column.id);
        if (mark === undefined) continue;

        const x = (column.x / 100) * width;

        context.fillText(
          cleanNumber(mark),
          x,
          y
        );
      }
    }

    context.restore();
  };

  const renderPreview = async (
    selectedFile: File,
    kind: 'pdf' | 'image'
  ) => {
    if (kind === 'image') {
      const url = URL.createObjectURL(selectedFile);
      const image = new Image();

      image.onload = () => {
        setImageElement(image);
        setPreviewUrl(url);

        const canvas = previewCanvasRef.current;
        if (!canvas) return;

        const scale = Math.min(1200 / image.width, 1);
        canvas.width = image.width * scale;
        canvas.height = image.height * scale;

        const context = canvas.getContext('2d');
        if (!context) return;

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        drawOverlay(context, canvas.width, canvas.height, 0);
      };

      image.onerror = () => setError('تعذر فتح الصورة.');
      image.src = url;
      return;
    }

    const bytes = await selectedFile.arrayBuffer();
    setPdfBytes(bytes);

    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes.slice(0)),
    }).promise;

    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    const context = canvas.getContext('2d');
    if (!context) return;

    await page.render({
      canvasContext: context,
      canvas,
      viewport,
    }).promise;

    drawOverlay(context, canvas.width, canvas.height, 0);
    setPreviewUrl('pdf-preview');
  };

  const handleFile = async (selected: File) => {
    setError('');

    const isPdf = selected.type === 'application/pdf';
    const isImage = ['image/png', 'image/jpeg'].includes(selected.type);

    if (!isPdf && !isImage) {
      setError('اختار PDF أو PNG أو JPG فقط.');
      return;
    }

    if (selected.size > MAX_SIZE) {
      setError('حجم الملف خاصو ما يفوتش 20 MB.');
      return;
    }

    setBusy(true);
    setFile(selected);
    setImageElement(null);
    setPdfBytes(null);
    setPreviewUrl('');

    try {
      const kind = isPdf ? 'pdf' : 'image';
      setFileKind(kind);
      await renderPreview(selected, kind);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'وقع خطأ أثناء فتح الملف.'
      );
      setFile(null);
      setFileKind(null);
    } finally {
      setBusy(false);
    }
  };

  const refreshPreview = async () => {
    if (!file || !fileKind) return;

    try {
      if (fileKind === 'image' && imageElement) {
        const canvas = previewCanvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;

        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(imageElement, 0, 0, canvas.width, canvas.height);
        drawOverlay(context, canvas.width, canvas.height, 0);
      } else if (fileKind === 'pdf' && pdfBytes) {
        const document = await pdfjs.getDocument({
          data: new Uint8Array(pdfBytes.slice(0)),
        }).promise;

        const page = await document.getPage(1);
        const viewport = page.getViewport({ scale: 1.5 });

        const canvas = previewCanvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;

        await page.render({
          canvasContext: context,
          canvas,
          viewport,
        }).promise;

        drawOverlay(context, canvas.width, canvas.height, 0);
      }
    } catch {
      setError('تعذر تحديث المعاينة.');
    }
  };

  // Create a brand-new PDF. The uploaded template is rasterized as a high-resolution
  // background so the exported pages look like photocopies of the template, while
  // the marks are drawn cleanly on top. The uploaded PDF itself is never modified.
  const exportPdf = async () => {
    if (!validateBeforeExport() || !file || !fileKind) return;

    setBusy(true);
    setError('');

    try {
      const output = await PDFDocument.create();
      const font = await output.embedFont(StandardFonts.HelveticaBold);
      const requiredPages = Math.max(1, Math.ceil(students.length / rowsPerPage));

      type RenderedTemplatePage = {
        pngBytes: Uint8Array;
        width: number;
        height: number;
      };
      const renderedPages: RenderedTemplatePage[] = [];

      if (fileKind === 'pdf') {
        if (!pdfBytes) {
          throw new Error('ملف PDF الأصلي غير جاهز. عاود رفع الوثيقة.');
        }

        const sourcePdf = await pdfjs.getDocument({
          data: new Uint8Array(pdfBytes.slice(0)),
        }).promise;

        // Render each source page at high resolution once. If the class needs
        // more pages than the template has, the last template page is repeated.
        for (let pageNumber = 1; pageNumber <= sourcePdf.numPages; pageNumber += 1) {
          const sourcePage = await sourcePdf.getPage(pageNumber);
          const baseViewport = sourcePage.getViewport({ scale: 1 });
          const renderScale = 2.5;
          const renderViewport = sourcePage.getViewport({ scale: renderScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('تعذر تجهيز صورة القالب للتصدير.');

          await sourcePage.render({
            canvasContext: context,
            canvas,
            viewport: renderViewport,
          }).promise;

          const dataUrl = canvas.toDataURL('image/png');
          const base64 = dataUrl.split(',')[1];
          if (!base64) throw new Error('تعذر تحويل صفحة القالب إلى صورة.');
          const binary = atob(base64);
          const pngBytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) {
            pngBytes[index] = binary.charCodeAt(index);
          }

          renderedPages.push({
            pngBytes,
            width: baseViewport.width,
            height: baseViewport.height,
          });
          canvas.width = 0;
          canvas.height = 0;
        }
      } else {
        const imageBytes = new Uint8Array(await file.arrayBuffer());
        const embedded = file.type === 'image/png'
          ? await output.embedPng(imageBytes)
          : await output.embedJpg(imageBytes);
        renderedPages.push({
          pngBytes: imageBytes,
          width: embedded.width,
          height: embedded.height,
        });
      }

      if (renderedPages.length === 0) {
        throw new Error('القالب ما فيه حتى صفحة قابلة للتصدير.');
      }

      for (let pageIndex = 0; pageIndex < requiredPages; pageIndex += 1) {
        const templatePage = renderedPages[Math.min(pageIndex, renderedPages.length - 1)];
        const pageWidth = fileKind === 'pdf'
          ? templatePage.width
          : (templatePage.width >= templatePage.height ? 842 : 595);
        const pageHeight = fileKind === 'pdf'
          ? templatePage.height
          : pageWidth * (templatePage.height / templatePage.width);

        const page = output.addPage([pageWidth, pageHeight]);
        const background = fileKind === 'pdf'
          ? await output.embedPng(templatePage.pngBytes)
          : file!.type === 'image/png'
            ? await output.embedPng(templatePage.pngBytes)
            : await output.embedJpg(templatePage.pngBytes);

        // Full-page raster background: the new PDF visually reproduces the template.
        page.drawImage(background, {
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        });

        const firstStudentIndex = pageIndex * rowsPerPage;
        const scaledFontSize = fontSize * (pageWidth / 595);

        for (let row = 0; row < rowsPerPage; row += 1) {
          const studentIndex = firstStudentIndex + row;
          if (studentIndex >= students.length) break;

          // rowStart and rowHeight are percentages measured from the top.
          const yFromTop = ((rowStart + row * rowHeight) / 100) * pageHeight;
          const textY = pageHeight - yFromTop - scaledFontSize * 0.5;

          for (const column of columns) {
            const mark = getMark(studentIndex, column.id);
            if (mark === undefined || !Number.isFinite(mark)) continue;

            const text = cleanNumber(mark);
            const centerX = (column.x / 100) * pageWidth;
            const textWidth = font.widthOfTextAtSize(text, scaledFontSize);

            page.drawText(text, {
              x: centerX - textWidth / 2,
              y: textY,
              size: scaledFontSize,
              font,
              color: rgb(0.07, 0.09, 0.15),
            });
          }
        }
      }

      const outputBytes = await output.save();
      const blob = new Blob([outputBytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `photocopy-mark-list-${Date.now()}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'تعذر إنشاء ملف PDF.'
      );
    } finally {
      setBusy(false);
    }
  };

  const missingCount = students.filter((student, index) =>
    columns.some((column) => getMark(index, column.id) === undefined)
  ).length;

  const handlePreviewCalibrationClick = (event: MouseEvent<HTMLCanvasElement>) => {
    if (!calibrationMode) return;
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    const xPercent = ((event.clientX - bounds.left) / bounds.width) * 100;
    const yPercent = ((event.clientY - bounds.top) / bounds.height) * 100;

    if (calibrationMode === 'rowStart') {
      setRowStart(Number(yPercent.toFixed(2)));
      setCalibrationMode(null);
    } else if (calibrationMode === 'rowSpacing') {
      if (firstSpacingPoint === null) {
        setFirstSpacingPoint(yPercent);
        setError('دابا كليكي على وسط السطر الثاني الموالي مباشرة.');
        return;
      }
      const spacing = Math.abs(yPercent - firstSpacingPoint);
      if (spacing <= 0 || spacing > 10) {
        setError('المسافة غير صالحة. اختار جوج أسطر متتابعين بوضوح.');
        setFirstSpacingPoint(null);
        return;
      }
      setRowHeight(Number(spacing.toFixed(3)));
      setFirstSpacingPoint(null);
      setCalibrationMode(null);
      setError('');
    } else if (calibrationMode === 'column') {
      updateColumn(calibrationColumnId, { x: Number(xPercent.toFixed(2)) });
      setCalibrationMode(null);
    }
  };

  useEffect(() => {
    if (file && previewUrl) void refreshPreview();
  }, [rowStart, rowHeight, columns]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3">
      <div className="flex max-h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Fill Marks List
            </h2>
            <p className="text-sm text-slate-500">
              القسم المختار: {classes.find((room) => room.id === classId)?.name ?? '—'} — مطابقة النقط بمعرّف التلميذ
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-slate-100"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[340px_1fr]">
          <section className="space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
              <label className="mb-2 block text-sm font-semibold text-sky-950">
                Class to export
              </label>
              <select
                value={classId}
                onChange={(event) => onClassChange(event.target.value)}
                disabled={busy}
                className="w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm"
              >
                {classes.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} — {room.grade} ({room.academicYear})
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-sky-800">
                {students.length} students. Scores are matched by Student ID and limited to this class.
              </p>
            </div>
            <div className="rounded-xl border-2 border-dashed border-slate-300 p-5 text-center">
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                className="hidden"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) void handleFile(selected);
                  event.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white"
              >
                <Upload size={17} />
                Upload template (PDF / image)
              </button>

              <p className="mt-2 text-xs text-slate-500">
                PDF, PNG, JPG · Maximum 20 MB
              </p>

              {file && (
                <p className="mt-3 break-all text-sm font-medium text-slate-700">
                  {file.name}
                </p>
              )}
            </div>

            <div className="rounded-xl border p-4">
              <h3 className="mb-3 font-semibold">Saved templates</h3>
              <div className="space-y-2">
                <select
                  value={selectedTemplateId}
                  onChange={(event) => setSelectedTemplateId(event.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  disabled={templatesLoading || templates.length === 0}
                >
                  <option value="">
                    {templatesLoading
                      ? 'Loading templates…'
                      : templates.length
                        ? 'Select a saved template'
                        : 'No saved templates yet'}
                  </option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void applySavedTemplate()}
                    disabled={!selectedTemplateId || busy}
                    className="flex-1 rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Use template
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeSavedTemplate()}
                    disabled={!selectedTemplateId || busy}
                    className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-600 disabled:opacity-50"
                    aria-label="Delete selected template"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="border-t pt-3">
                  <input
                    value={templateName}
                    onChange={(event) => setTemplateName(event.target.value)}
                    placeholder="New template name"
                    className="mb-2 w-full rounded-lg border px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void saveCurrentTemplate()}
                    disabled={!file || !templateName.trim() || busy}
                    className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Save current document as template
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border p-4">
              <h3 className="mb-3 font-semibold">Student rows</h3>

              <label className="mb-2 block text-sm">
                First student row position: {rowStart}%
              </label>
              <input
                type="range"
                min="5"
                max="95"
                value={rowStart}
                onChange={(event) => setRowStart(Number(event.target.value))}
                className="w-full"
              />

              <label className="mb-2 mt-4 block text-sm">
                Distance between rows: {rowHeight}%
              </label>
              <input
                type="range"
                min="0.5"
                max="8"
                step="0.1"
                value={rowHeight}
                onChange={(event) => setRowHeight(Number(event.target.value))}
                className="w-full"
              />

              <label className="mb-2 mt-4 block text-sm">
                Students per page
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={rowsPerPage}
                onChange={(event) =>
                  setRowsPerPage(Math.max(1, Number(event.target.value)))
                }
                className="w-full rounded-lg border px-3 py-2"
              />

              <label className="mb-2 mt-4 block text-sm">
                Mark font size: {fontSize}
              </label>
              <input
                type="range"
                min="6"
                max="20"
                value={fontSize}
                onChange={(event) => setFontSize(Number(event.target.value))}
                className="w-full"
              />
            </div>

            <div className="rounded-xl border p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold">Mark columns</h3>
                <button
                  type="button"
                  onClick={addColumn}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
                >
                  <Plus size={14} />
                  Add column
                </button>
              </div>

              <div className="space-y-3">
                {columns.map((column) => (
                  <div key={column.id} className="rounded-lg bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">
                        Column
                      </span>
                      {columns.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeColumn(column.id)}
                          className="text-rose-600"
                          aria-label="Remove column"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>

                    <input
                      value={column.label}
                      onChange={(event) =>
                        updateColumn(column.id, { label: event.target.value })
                      }
                      placeholder="Column label"
                      className="mb-2 w-full rounded-lg border px-2 py-1.5 text-sm"
                    />

                    <select
                      value={column.source}
                      onChange={(event) => {
                        const source = event.target.value as ColumnSource;
                        const maxScore =
                          source === 'Quiz 1' || source === 'Quiz 2' ? 10 : 20;

                        updateColumn(column.id, { source, maxScore });
                      }}
                      className="mb-2 w-full rounded-lg border px-2 py-1.5 text-sm"
                    >
                      <option value="Quiz 1">Quiz 1</option>
                      <option value="Quiz 2">Quiz 2</option>
                      <option value="Global Test">Global Test</option>
                      <option value="Diagnostic Test">Diagnostic Test</option>
                      <option value="Integrated Activities">
                        Integrated Activities
                      </option>
                    </select>

                    {column.source === 'Integrated Activities' && (
                      <label className="mb-2 block text-xs text-slate-600">
                        Activity date
                        <input
                          type="date"
                          value={selectedDate}
                          onChange={(event) => setSelectedDate(event.target.value)}
                          className="mt-1 w-full rounded-lg border px-2 py-1.5 text-sm"
                        />
                      </label>
                    )}

                    <label className="block text-xs text-slate-600">
                      Horizontal position: {column.x}%
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={column.x}
                        onChange={(event) =>
                          updateColumn(column.id, { x: Number(event.target.value) })
                        }
                        className="mt-1 w-full"
                      />
                    </label>

                    <p className="mt-1 text-xs text-slate-500">
                      Maximum: {column.maxScore}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <p>Students in class: <strong>{students.length}</strong></p>
              <p>Students with at least one missing mark: <strong>{missingCount}</strong></p>
              <p className="mt-2 text-xs text-amber-700">
                تأكد أن ترتيب اللائحة مطابق لترتيب التلاميذ فالتطبيق. الخانات الفارغة فالسجلات غتبقى فارغة فالوثيقة.
              </p>
            </div>

            <div className={`rounded-lg p-3 text-sm ${validationIssues.length ? 'border border-rose-200 bg-rose-50 text-rose-800' : 'border border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
              <p className="font-semibold">
                {validationIssues.length
                  ? `خاص التصحيح قبل التصدير: ${validationIssues.length} مشكل`
                  : 'فحص البيانات سليم — يمكن التصدير'}
              </p>
              {validationIssues.length > 0 && (
                <ul className="mt-2 list-inside list-disc space-y-1 text-xs">
                  {validationIssues.slice(0, 5).map((issue, index) => (
                    <li key={`${index}-${issue}`}>{issue}</li>
                  ))}
                  {validationIssues.length > 5 && (
                    <li>و {validationIssues.length - 5} مشاكل أخرى…</li>
                  )}
                </ul>
              )}
            </div>
          </section>

          <section className="min-w-0 space-y-3">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
              <h3 className="font-semibold text-sky-900">Template calibration</h3>
              <p className="mt-1 text-xs text-sky-800">
                عاير كل قالب بوحدو: اختار العملية، ومن بعد كليكي مباشرة على المعاينة.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => { setCalibrationMode('rowStart'); setFirstSpacingPoint(null); setError('كليكي على وسط خانة أول تلميذ فالسطر الأول.'); }}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${calibrationMode === 'rowStart' ? 'bg-sky-700 text-white' : 'border bg-white text-sky-900'}`}
                >
                  Set first student row
                </button>
                <button
                  type="button"
                  onClick={() => { setCalibrationMode('rowSpacing'); setFirstSpacingPoint(null); setError('كليكي أولاً على وسط السطر الأول، ثم وسط السطر الثاني الموالي.'); }}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${calibrationMode === 'rowSpacing' ? 'bg-sky-700 text-white' : 'border bg-white text-sky-900'}`}
                >
                  Set row spacing (2 clicks)
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select
                  value={calibrationColumnId}
                  onChange={(event) => setCalibrationColumnId(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border bg-white px-2 py-2 text-xs"
                >
                  {columns.map((column) => (
                    <option key={column.id} value={column.id}>{column.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => { setCalibrationMode('column'); setFirstSpacingPoint(null); setError('كليكي على وسط الخانة ديال العمود المختار.'); }}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${calibrationMode === 'column' ? 'bg-sky-700 text-white' : 'border bg-white text-sky-900'}`}
                >
                  Set column position
                </button>
                <button
                  type="button"
                  onClick={() => { setCalibrationMode(null); setFirstSpacingPoint(null); setError(''); }}
                  className="rounded-lg border bg-white px-3 py-2 text-xs"
                >
                  Cancel calibration
                </button>
              </div>
              {calibrationMode && (
                <p className="mt-2 text-xs font-semibold text-sky-900">
                  Calibration active — click the correct position on the preview.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Preview</h3>
              <button
                type="button"
                onClick={() => void refreshPreview()}
                disabled={!file || busy}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Refresh preview
              </button>
            </div>

            {busy && (
              <p className="text-sm text-slate-500">Processing file…</p>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}

            {!file && (
              <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border bg-slate-50 text-slate-400">
                <FileText size={42} />
                <p className="mt-3 text-sm">Upload your blank template</p>
              </div>
            )}

            {file && (
              <div className="max-h-[65vh] overflow-auto rounded-xl border bg-slate-100 p-2">
                <canvas
                  ref={previewCanvasRef}
                  onClick={handlePreviewCalibrationClick}
                  className={`mx-auto h-auto max-w-full bg-white shadow ${calibrationMode ? 'cursor-crosshair' : ''}`}
                />
              </div>
            )}

            {file && (
              <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={busy || !previewUrl || validationIssues.length > 0}
                  onClick={() => void exportPdf()}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Download size={16} />
                  Export PDF
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
