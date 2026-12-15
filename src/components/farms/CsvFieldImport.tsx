import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient } from '../../services/apiClient';
import { Farm, Field, CropType, SoilType, AreaUnit, IrrigationType } from '../../types';
import { X, Download, AlertCircle, CheckCircle, FileText, Plus, Trash2, RefreshCw } from 'lucide-react';

const VALID_CROPS: CropType[] = ['Rice', 'Wheat', 'Cotton', 'Maize', 'Sugarcane', 'Groundnut', 'Tomato', 'Other'];
const VALID_SOILS: SoilType[] = ['Sandy', 'Clay', 'Loamy', 'Silt', 'Black Soil', 'Red Soil'];
const VALID_UNITS: AreaUnit[] = ['Acres', 'Hectares'];
const VALID_IRRIGATION: IrrigationType[] = ['Drip Irrigation', 'Sprinkler Irrigation', 'Flood Irrigation', 'Manual Irrigation', 'Other'];

interface CsvRow {
  field_name?: string;
  crop_type?: string;
  soil_type?: string;
  area?: string;
  area_unit?: string;
  planting_date?: string;
  irrigation_type?: string;
  description?: string;
  flow_rate_lph?: string;
  latitude?: string;
  longitude?: string;
  [key: string]: string | undefined;
}

interface ValidatedRow {
  rowIndex: number;
  valid: boolean;
  errors: string[];
  field?: Field;
  field_name?: string;
  crop_type?: string;
  soil_type?: string;
  area?: string;
  area_unit?: string;
  planting_date?: string;
  irrigation_type?: string;
  description?: string;
  flow_rate_lph?: string;
  latitude?: string;
  longitude?: string;
}

interface CsvFieldImportProps {
  farmId: string;
  onImported: (fields: Field[]) => void;
  onClose: () => void;
}

export const CsvFieldImport: React.FC<CsvFieldImportProps> = ({
  farmId,
  onImported,
  onClose,
}) => {
  const { t, language } = useLanguage();

  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ValidatedRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<boolean>(false);

  const validCount = rows.filter((r) => r.valid).length;
  const invalidCount = rows.filter((r) => !r.valid).length;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.csv')) {
      alert(t('csvUploadError'));
      return;
    }
    setFile(f);
    setRows([]);
    setImported(false);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length === 0) return;

      const headerLine = lines[0];
      const headers = headerLine.split(',').map((h) => h.trim().replace(/"/g, ''));
      const dataLines = lines.slice(1);

      const validated: ValidatedRow[] = dataLines.map((line, idx) => {
        const values = line.split(',').map((v) => v.trim().replace(/"/g, ''));
        const row: CsvRow = {};
        headers.forEach((h, hi) => { row[h] = values[hi] || ''; });
        return validateRow(row, idx + 2);
      });
      setRows(validated);
    };
    reader.readAsText(f);
  };

  const validateRow = (row: CsvRow, rowIndex: number): ValidatedRow => {
    const errors: string[] = [];

    if (!row.field_name?.trim()) errors.push('Field name is required');
    if (!row.crop_type?.trim()) errors.push(t('cropRequiredError'));
    else if (!VALID_CROPS.includes(row.crop_type as CropType)) errors.push(t('invalidCropTypeError', undefined, { value: row.crop_type }));
    if (!row.soil_type?.trim()) errors.push(t('soilRequiredError'));
    else if (!VALID_SOILS.includes(row.soil_type as SoilType)) errors.push(t('invalidSoilTypeError', undefined, { value: row.soil_type }));

    const areaNum = parseFloat(row.area!);
    if (!row.area || isNaN(areaNum) || areaNum <= 0) errors.push('Area must be a positive number');

    const unit = row.area_unit || 'Acres';
    if (!VALID_UNITS.includes(unit as AreaUnit)) errors.push(t('invalidAreaUnitError', undefined, { value: unit }));

    if (row.planting_date && isNaN(new Date(row.planting_date).getTime())) errors.push(t('invalidPlantingDateError'));

    if (row.irrigation_type && !VALID_IRRIGATION.includes(row.irrigation_type as IrrigationType)) {
      errors.push(t('invalidIrrigationTypeError', undefined, { value: row.irrigation_type }));
    }

    if (row.flow_rate_lph !== '' && row.flow_rate_lph !== undefined) {
      const fr = parseFloat(row.flow_rate_lph);
      if (isNaN(fr) || fr < 0) errors.push('Flow rate must be a non-negative number');
    }

    if (row.latitude !== '' && row.latitude !== undefined) {
      const lat = parseFloat(row.latitude);
      if (isNaN(lat) || lat < -90 || lat > 90) errors.push('Latitude must be between -90 and 90');
    }

    if (row.longitude !== '' && row.longitude !== undefined) {
      const lon = parseFloat(row.longitude);
      if (isNaN(lon) || lon < -180 || lon > 180) errors.push('Longitude must be between -180 and 180');
    }

    const valid = errors.length === 0;
    let field: Field | undefined;
    if (valid) {
      field = {
        id: `field-csv-${rowIndex}-${Date.now()}`,
        farmId,
        name: row.field_name!.trim(),
        fieldName: row.field_name!.trim(),
        cropType: row.crop_type! as CropType,
        soilType: row.soil_type! as SoilType,
        areaAcres: parseFloat(row.area!),
        fieldArea: parseFloat(row.area!),
        plantingDate: row.planting_date || undefined,
        sowingDate: row.planting_date || '',
        irrigationType: (row.irrigation_type || 'Manual Irrigation') as IrrigationType,
        description: row.description?.trim() || undefined,
        flowRateLph: row.flow_rate_lph ? parseFloat(row.flow_rate_lph) : undefined,
        latitude: row.latitude ? parseFloat(row.latitude) : undefined,
        longitude: row.longitude ? parseFloat(row.longitude) : undefined,
      };
    }

    return { ...row, rowIndex, valid, errors, field };
  };

  const toggleRowValidity = (index: number) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, valid: !r.valid } : r)));
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  const handleImport = async () => {
    const validRows = rows.filter((r) => r.valid && r.field);
    if (validRows.length === 0) return;

    setImporting(true);
    const created: Field[] = [];
    const errors: string[] = [];

    for (const row of validRows) {
      if (!row.field) continue;
      try {
        const createdField = await apiClient.createField(farmId, {
          field_name: row.field.name,
          crop_type: row.field.cropType,
          soil_type: row.field.soilType,
          area: row.field.areaAcres,
          area_unit: row.area_unit || 'Acres',
          planting_date: row.field.plantingDate ? new Date(row.field.plantingDate) : undefined,
          irrigation_type: row.field.irrigationType || 'Manual Irrigation',
          flow_rate_lph: row.field.flowRateLph,
        });
        created.push({
          id: createdField.id,
          farmId: createdField.farm_id,
          name: createdField.field_name,
          fieldName: createdField.field_name,
          cropType: createdField.crop_type as CropType,
          soilType: createdField.soil_type as SoilType,
          areaAcres: createdField.area,
          fieldArea: createdField.area,
          plantingDate: createdField.planting_date || '',
          sowingDate: createdField.planting_date || '',
          irrigationType: createdField.irrigation_type as IrrigationType,
          description: undefined,
          flowRateLph: createdField.flow_rate_lph || undefined,
        });
      } catch (err: any) {
        errors.push(`${row.field_name}: ${err.message}`);
      }
    }

    setImporting(false);
    if (created.length > 0) {
      setImported(true);
      onImported(created);
    }
    if (errors.length > 0) {
      alert(errors.join('\n'));
    }
  };

  const downloadTemplate = () => {
    const headers = 'field_name,crop_type,soil_type,area,area_unit,planting_date,irrigation_type,description,flow_rate_lph,latitude,longitude';
    const example = 'North Block,Rice,Loamy,2.5,Acres,2026-01-15,Drip Irrigation,Primary plot,2000,12.9716,77.5946';
    const blob = new Blob([headers + '\n' + example + '\n'], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'field_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (imported) {
    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
        <div className="bg-[#10251F] rounded-3xl p-8 text-center border border-[#244D3F] text-[#F4F8F5] max-w-md animate-scale-in">
          <CheckCircle className="w-16 h-16 text-[#64D995] mx-auto mb-4" />
          <h3 className="font-black text-lg text-[#F4F8F5] mb-2">{t('importCompleteTitle')}</h3>
          <p className="text-xs text-[#A9BDB1] mb-6">{validCount} field(s) imported successfully.</p>
          <button
            onClick={onClose}
            className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#2E8B57] to-[#1F6B41] text-white font-bold text-sm cursor-pointer"
          >
            {'Done'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-6">
      <div className="bg-[#10251F] rounded-3xl p-6 sm:p-8 w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-[#244D3F] shadow-2xl text-[#F4F8F5] animate-scale-in">
        <div className="flex items-center justify-between pb-3 border-b border-[#244D3F] mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2E8B57] to-[#1F6B41] flex items-center justify-center text-white">
              <FileText className="w-6 h-6 text-white" />
            </div>
            <div>
                <h3 className="font-extrabold text-lg text-[#F4F8F5]">{t('importFieldsCsv')}</h3>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-full text-[#A9BDB1] hover:text-[#F4F8F5] hover:bg-[#17332A] transition-colors cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Template download */}
        <div className="mb-4">
          <button
            onClick={downloadTemplate}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#244D3F] bg-[#17332A] text-xs text-[#A9BDB1] hover:text-[#64D995] hover:border-[#64D995] transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('downloadCsvTemplate')}</span>
          </button>
        </div>

        {/* File upload */}
        <div className="mb-6 border border-[#244D3F]/50 rounded-2xl p-4 bg-[#17332A]">
          <label className="block text-xs font-bold text-[#A9BDB1] mb-2">{t('selectCsvFile')}</label>
          <input
            type="file"
            accept=".csv"
            onChange={handleFileChange}
            className="w-full text-sm text-[#F4F8F5] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-[#2E8B57] file:text-white hover:file:bg-[#359d63] cursor-pointer"
          />
          {file && (
            <p className="text-[10px] text-[#A9BDB1]/70 mt-1">{file.name} ({Math.round(file.size / 1024)} KB)</p>
          )}
        </div>

        {/* Preview table */}
        {rows.length > 0 && (
          <>
            <div className="flex items-center justify-between mb-3">
              <h4 className="font-bold text-sm text-[#F4F8F5]">
                <FileText className="w-4 h-4 inline text-[#64D995] mr-2" />
                {'Preview'} ({validCount} valid, {invalidCount} invalid)
              </h4>
              <div className="flex gap-2">
                <button
                  onClick={() => setRows(rows.map(r => ({ ...r, valid: true })))}
                  className="px-2 py-1 rounded text-[10px] text-[#A9BDB1] hover:text-[#64D995] transition-colors cursor-pointer"
                >
                  {t('markAllValidLabel')}
                </button>
                <button
                  onClick={() => { setFile(null); setRows([]); }}
                  className="px-2 py-1 rounded text-[10px] text-[#A9BDB1] hover:text-[#F4B740] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto mb-6">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-[#244D3F]/60 bg-[#17332A]">
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider w-8">#</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('fieldName')}</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('cropWordLabel')}</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('soilWordLabel')}</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('areaWordLabel')}</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('statusWordLabel')}</th>
                    <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('actionsWordLabel')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i} className={`border-b border-[#244D3F]/40 ${row.valid ? '' : 'bg-[#E45B5B]/10'}`}>
                      <td className="py-2 text-[#A9BDB1]">{row.rowIndex}</td>
                      <td className="py-2 text-[#F4F8F5] font-medium truncate max-w-[120px]">{row.field_name}</td>
                      <td className="py-2 text-[#A9BDB1]">{row.crop_type}</td>
                      <td className="py-2 text-[#A9BDB1]">{row.soil_type}</td>
                      <td className="py-2 text-[#A9BDB1]">{row.area}{row.area_unit || ' Acres'}</td>
                      <td className="py-2">
                        {row.valid ? (
                          <span className="text-[10px] text-[#64D995] font-bold">{t('validWordLabel')}</span>
                        ) : (
                          <span className="text-[10px] text-[#E45B5B] font-bold">{t('invalidWordLabel')}</span>
                        )}
                      </td>
                      <td className="py-2">
                        {!row.valid && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => toggleRowValidity(i)}
                              className="px-1.5 py-0.5 rounded text-[10px] text-[#64D995] border border-[#64D995]/30 hover:bg-[#64D995]/20 cursor-pointer"
                              title={t('overrideLabel')}
                            >
                              {t('overrideLabel')}
                            </button>
                          </div>
                        )}
                        {row.errors.length > 0 && (
                          <div className="text-[9px] text-[#E45B5B]/80 mt-1">
                            {row.errors.slice(0, 2).join('; ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {invalidCount > 0 && (
              <div className="bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-xl p-3 mb-4">
                <p className="text-xs text-[#E45B5B] font-bold mb-1">{t('invalidRowsTitle')}</p>
                <p className="text-[10px] text-[#A9BDB1]">
                  {t('rowsWithErrorsNote', undefined, { count: invalidCount })}
                </p>
              </div>
            )}

            {/* Import actions */}
            <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#244D3F]/60">
              <button
                onClick={() => setFile(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#17332A] border border-[#244D3F] text-[#A9BDB1] hover:text-[#F4F8F5] hover:bg-[#1D4033] text-xs font-bold transition-colors cursor-pointer"
              >
                {'Change File'}
              </button>
              <button
                onClick={handleImport}
                disabled={importing || validCount === 0}
                className={`flex-1 py-2.5 rounded-xl text-white font-bold text-xs cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                  importing
                    ? 'bg-[#A9BDB1] animate-pulse'
                    : 'bg-gradient-to-r from-[#2E8B57] to-[#1F6B41] hover:from-[#359d63] hover:to-[#247c4b] shadow-lg shadow-[#2E8B57]/30'
                }`}
              >
                {importing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin mr-2" />
                    {'Importing…'}
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 mr-1.5" />
                    {t('importValidFieldsLabel')}
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {!file && rows.length === 0 && (
          <div className="text-center py-8">
            <FileText className="w-12 h-12 text-[#A9BDB1]/30 mx-auto mb-3" />
            <p className="text-xs text-[#A9BDB1] mb-4">{t('noFileSelectedCsv')}</p>
            <div className="text-[10px] text-[#A9BDB1]/60 leading-relaxed max-w-sm mx-auto">
              <p className="font-bold text-[#F4F8F5] mb-2">{t('expectedColumnsLabel')}</p>
              field_name, crop_type, soil_type, area, area_unit, planting_date, irrigation_type, description, flow_rate_lph, latitude, longitude
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
